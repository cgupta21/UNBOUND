const PC = (() => {
  const env = typeof PCEnv !== 'undefined' ? PCEnv : require('./environment.js');
  const collision = typeof PCCollision !== 'undefined' ? PCCollision : require('./collision.js');
  const placement = typeof PCPlacement !== 'undefined' ? PCPlacement : require('./placement.js');
  const vehicles = typeof PCVehicles !== 'undefined' ? PCVehicles : require('./vehicles.js');
  const police = typeof PCPolice !== 'undefined' ? PCPolice : require('./police.js');
  const missions = typeof PCMissions !== 'undefined' ? PCMissions : require('./missions.js');
  const npc = typeof PCNpc !== 'undefined' ? PCNpc : require('./npc.js');
  const motion = typeof PCMotion !== 'undefined' ? PCMotion : require('./motion.js');

  const {
    xs,
    zs,
    TAU,
    clamp,
    dist,
    angle,
    seed,
    solids,
    buildings,
    lots,
    props,
    stops,
    docks,
    sea,
    rooms,
    film,
    garage,
    signal,
  } = env;
  const { contracts } = missions;
  const carColors = ['#ec704f', '#4aaeb5', '#f5c563', '#d9ded2', '#9476ad', '#6387b3', '#b84b56'];
  function car(id, x, z, h, color, style = 0) {
    return { id, x, z, h, color, style, speed: 0, steer: 0 };
  }
  // --- Collision & Pathfinding Wrappers ---

  const allowed = (p, r) => collision.allowed(p, r, solids);
  function roomFree(id, x, z) {
    const mall = id === 'mall';
    return (
      Math.abs(x) < (mall ? 13.6 : 6.6) &&
      z > -2.15 &&
      z < 4.75 &&
      !(Math.abs(x) > 4 && (!mall || Math.abs(x) < 6.9) && Math.abs(z) < 2.7)
    );
  }
  // --- Core Game Simulation ---

  class Game {
    constructor(save) {
      this.r = seed(8231);
      this.time = 0;
      this.money = 0;
      this.done = [];
      this.found = [];
      this.clock = 17.6;
      this.job = null;
      this.notice = null;
      this.dirty = false;
      this.cars = [
        car(0, 3.25, 48, 0, carColors[0]),
        car(1, -6, 8, Math.PI, carColors[1], 1),
        car(2, 62, 48, Math.PI, carColors[2], 2),
        car(3, 142, -95, 0, carColors[4], 1),
        car(4, 198, 80, Math.PI, carColors[3], 2),
      ];
      this.cars.push(
        { ...car(5, 6.5, 48, 0, '#45c4be'), bike: true },
        { ...car(6, 265, 88, Math.PI, '#cf6959'), bike: true }
      );
      this.player = { x: 3.25, z: 48, h: 0, car: 0, walk: 0 };
      this.motion = motion.create();
      this.traffic = [];
      this.pendingTraffic = [];
      this.retryTraffic = 0;
      this.people = [];
      this.carIndex = collision.createVehicleIndex();
      this.alert = null;
      this.lastImpact = -10;
      this.air = null;
      this.marine = [];
      for (const dock of docks)
        this.cars.push({ ...car(this.cars.length, dock.x, dock.z, 0, '#dc80ac'), boat: true });
      this.harborBoat = { x: -46, z: 64, h: 0, boat: true, id: 820 };
      // Reserve the saved fleet before generating any daily traffic or walkers.
      const carIds = this.restoreFleet(save);
      const addAircraft = !this.cars.some(v => v.heli);
      if (addAircraft) {
        this.cars.push({
          ...car(this.cars.length, -24, 49, 0, '#455668'),
          heli: true,
          alt: 0,
          acquired: true,
        });
        const heli = this.cars.at(-1);
        if (placement.landingFloor(this, heli, heli.x, heli.z)) this.recoverHelicopter(heli);
      }
      npc.spawnTraffic(this, car, carColors);
      npc.spawnPeople(this);
      this.nextPedestrianId = this.people.length;
      if (carIds) this.restoreScene(save, carIds);
      if (addAircraft) this.validateStart();
    }
    get vehicle() {
      return this.player.car === null ? null : this.cars[this.player.car];
    }
    get swimming() {
      return !this.vehicle && !this.inside && !this.motion.air && motion.water(this.player);
    }
    jump() {
      return motion.jump(this);
    }
    resetMotion() {
      this.motion = motion.create();
      this.player.walk = 0;
    }
    validateStart() {
      const v = this.vehicle;
      if (v) {
        if (v.heli) {
          if (v.alt < 3 && placement.landingFloor(this, v, v.x, v.z) > v.alt)
            this.recoverHelicopter(v);
        } else if (!v.boat) {
          const spot = placement.roadSpot(this, v, { x: v.x, z: v.z, h: v.h });
          if (spot) Object.assign(v, spot);
        }
        this.syncDriver();
      } else if (
        !this.inside &&
        !motion.coast(this.player.x, this.player.z) &&
        (!placement.freeFoot(this, this.player) ||
          (this.officer && dist(this.player, this.officer) < 0.72 - 1e-6))
      ) {
        const spot = placement.footSpot(this, this.player);
        if (spot) Object.assign(this.player, spot);
      }
    }
    syncDriver() {
      const v = this.vehicle;
      if (v) Object.assign(this.player, { x: v.x, z: v.z, h: v.h });
    }
    startSunset() {
      if (this.busted || (this.vehicle?.heli && this.vehicle.alt > 0.05)) return false;
      const car = this.cars[0];
      const spot = placement.roadSpot(this, car, { x: 139.25, z: 49, h: 0 });
      if (!spot) return false;
      if (this.vehicle) this.vehicle.speed = 0;
      this.inside = null;
      this.clock = 18.55;
      Object.assign(car, spot, { speed: 0, steer: 0 });
      vehicles.enterVehicle(car, this.player);
      this.resetMotion();
      return true;
    }
    notify(title, detail = '') {
      this.notice = { title, detail, until: this.time + 4 };
    }
    startJob(id) {
      return missions.startJob(this, id);
    }
    objective() {
      return missions.objective(this);
    }
    atStreetObjective(o = this.objective()) {
      return (
        !!o && !o.room && !this.inside && dist(this.player, o) <= (o.mode === 'foot' ? 3.5 : 10.5)
      );
    }
    prioritizeStreetObjective(o = this.objective()) {
      // A car-only marker may cover an entire doorway. On foot, keep the
      // entrance usable unless the nearby street handoff can be performed.
      return this.atStreetObjective(o) && (o.mode === 'foot' || !this.entrance());
    }
    endJob() {
      missions.endJob(this);
    }
    advance() {
      if (this.motion.air || this.swimming) return false;
      return missions.advance(this);
    }
    entrance() {
      return !this.vehicle && !this.inside && rooms.find(r => dist(this.player, r) < 2.8);
    }
    get room() {
      return rooms.find(r => r.id === this.inside?.id);
    }
    atHost() {
      return this.inside && dist(this.inside, { x: 0, z: -2.8 }) < 2.7;
    }
    atExit() {
      return this.inside && dist(this.inside, { x: 0, z: 4.2 }) < 1.9;
    }
    doorway() {
      if (this.motion.air || this.swimming) return false;
      if (this.inside) {
        if (!this.atExit()) return false;
        const exit = placement.footSpot(this, { x: this.room.x, z: this.room.z });
        if (!exit) return false;
        Object.assign(this.player, exit);
        this.inside = null;
        this.notify('Back on the street');
      } else {
        const r = this.entrance();
        if (!r) return false;
        this.inside = { id: r.id, x: 0, z: 3.8, h: 0, walk: 0 };
        Object.assign(this.player, { x: r.x, z: r.z });
        this.notify(r.label, 'Walk to ' + r.host + ' and press E to talk.');
      }
      this.resetMotion();
      this.dirty = true;
      return true;
    }
    nearbyPatrolBoat() {
      return police.nearbyPatrolBoat(this);
    }
    takePoliceBoat(unit) {
      if (this.motion.air || this.busted) return false;
      this.resetMotion();
      return police.takePoliceBoat(this, unit, car);
    }
    nearestCar() {
      return [
        ...this.cars,
        ...this.traffic,
        ...this.marine,
        ...(this.harborBoat ? [this.harborBoat] : []),
      ]
        .filter(
          c =>
            (!this.swimming || c.boat) &&
            !(c.heli && c.alt > 0.05) &&
            dist(this.player, c) < (c.boat ? 8 : 4.8) &&
            !buildings.some(b => collision.intersection(this.player, c, b) >= 0)
        )
        .sort((a, b) => dist(this.player, a) - dist(this.player, b))[0];
    }
    redeployTraffic(c) {
      return npc.redeployTraffic(this, c, carColors);
    }
    deferTraffic(c) {
      this.traffic = this.traffic.filter(t => t !== c);
      this.patrols = this.patrols.filter(t => t !== c);
      if (!this.pendingTraffic.includes(c)) this.pendingTraffic.push(c);
      this.retryTraffic = 1;
    }
    retryPending(dt) {
      if (!this.pendingTraffic.length || (this.retryTraffic -= dt) > 0) return;
      // At most one full placement search per retry. Rotate failed slots.
      const c = this.pendingTraffic.shift();
      if (this.redeployTraffic(c)) {
        this.traffic.push(c);
        if (c.patrol) this.patrols.unshift(c);
        this.retryTraffic = 0.1;
      } else {
        this.pendingTraffic.push(c);
        this.retryTraffic = 1;
      }
    }
    takeTraffic(driver) {
      return npc.takeTraffic(this, driver, car, carColors);
    }
    nearestPed() {
      return npc.nearestPed(this);
    }
    // --- Vehicle Entry, Exit & Interactions ---

    toggleCar(allowTakeover = true) {
      const p = this.player,
        v = this.vehicle;
      if (this.inside || this.motion.air || this.busted) return false;
      if (v?.heli && v.alt > 0.05) {
        this.notify('Land before exiting', 'Hold C over clear ground.');
        return false;
      }
      if (v?.boat) {
        const unit = this.nearbyPatrolBoat();
        if (allowTakeover && unit && !v.policeBoat) return this.takePoliceBoat(unit);
        if (v.x < -47 && Math.abs(v.speed) > 0.6) {
          this.notify('Slow down to swim', 'Stop the boat or return to shore.');
          return false;
        }
      }
      if (v) {
        const s = vehicles.findExitSpot(v, {
          clearExit: s =>
            (v.boat && v.x < -47
              ? s.x >= -129.6 &&
                s.z >= -210.6 &&
                s.z <= 140.6 &&
                motion.coast(s.x, s.z) &&
                !collision.crossesCircle(v, s, { x: -91, z: -65 }, 1)
              : collision.clearPath(v, s, 0.4, solids)) &&
            (!this.officer || dist(s, this.officer) >= 0.72),
          traffic: this.traffic,
          cars: this.cars,
          marine: this.marine,
          harborBoat: this.harborBoat,
        });
        if (!s) {
          this.notify(
            v.boat
              ? v.x < -47
                ? 'Find room to swim'
                : 'Find a clear path to shore'
              : 'Find room to open the door'
          );
          return false;
        }
        vehicles.exitVehicle(v, p, s);
        this.resetMotion();
        if (this.swimming) this.motion.swim = 1;
        this.dirty = true;
        return true;
      }
      let c = this.nearestCar();
      if (!c) {
        this.notify('Walk closer to a vehicle');
        return false;
      }
      if (c === this.harborBoat || this.marine.includes(c)) return this.takePoliceBoat(c);
      if (this.traffic.includes(c)) c = this.takeTraffic(c);
      if (!c) return false;
      vehicles.enterVehicle(c, p);
      this.resetMotion();
      this.dirty = true;
      return true;
    }
    interact() {
      if (this.motion.air || this.swimming) return;
      if (this.atStreetObjective()) {
        this.advance();
        return;
      }
      if (!this.vehicle) {
        if (missions.collectFilm(this)) return;
        const ped = this.nearestPed();
        if (ped) npc.talkToNpc(this, ped);
      }
    }
    canRespray() {
      const v = this.vehicle;
      return (
        !!v && !v.boat && !v.heli && dist(this.player, garage) <= 10.5 && Math.abs(v.speed) <= 1.7
      );
    }
    respray(color) {
      if (
        !this.canRespray() ||
        !carColors.includes(color) ||
        this.vehicle.color === color ||
        this.money < 80
      )
        return false;
      this.money -= 80;
      this.vehicle.color = color;
      this.dirty = true;
      this.notify('Fresh paint', '−$80 · Palma Auto');
      return true;
    }
    dispatch(level) {
      police.dispatch(this, level, car);
    }
    supportTick(dt) {
      police.supportTick(this, dt);
    }
    policeSee(point, witness = false) {
      return police.policeSee(this, point, witness);
    }
    reportCrash(pedestrian = false) {
      police.reportCrash(this, pedestrian, car);
    }
    startPursuit(minimum, point) {
      police.startPursuit(this, minimum, point, car);
    }
    // --- AI Traffic, Pedestrians & Police Pursuit ---

    patrolTick(dt) {
      police.patrolTick(this, dt, car);
    }
    pedTick(n, dt, nearbyCars) {
      const x = n.x,
        z = n.z;
      npc.pedTick(this, n, dt, nearbyCars);
      if (x === n.x && z === n.z) return;
      const hits = v =>
        Math.abs(v.x - n.x) < 3 && Math.abs(v.z - n.z) < 3 && collision.hullGap(n, v) < 0.32 - 1e-6;
      if ((nearbyCars ? nearbyCars(n, 3) : this.cars).some(hits) || this.traffic.some(hits)) {
        n.x = x;
        n.z = z;
      }
    }
    trafficTick(c, dt, nearbyCars) {
      npc.trafficTick(this, c, dt, nearbyCars);
    }
    streetTick(dt, nearbyCars = this.carIndex.prepare(this.cars, this.vehicle)) {
      this.retryPending(dt);
      npc.retireDisplacedDrivers(this);
      for (const c of this.traffic) {
        const x = c.x,
          z = c.z;
        this.trafficTick(c, dt, nearbyCars);
        if (c.patrol && this.alert) continue;
        // A normal signal cycle takes 16 seconds. Only recycle distant
        // queues that have failed to move over two complete cycles.
        c.stationary = c.x === x && c.z === z ? (c.stationary || 0) + dt : 0;
        if (c.stationary >= 34 && dist(c, this.player) > 100) {
          c.stationary = 0;
          this.redeployTraffic(c);
        }
      }
      for (const n of this.people) this.pedTick(n, dt, nearbyCars);
    }
    driveContact(v, dx, dz, nearbyCars = this.carIndex.prepare(this.cars, v)) {
      return collision.resolveVehicleContact(v, dx, dz, {
        solids,
        cars: nearbyCars(v, 7),
        traffic: this.traffic,
        clamp,
        dist,
      });
    }
    // --- Player & Vehicle Physics Tick ---

    tick(dt, input = {}, viewH = this.player.h) {
      if (this.busted) return;
      if (this.inside) {
        this.time += dt;
        if (this.alert) {
          this.patrolTick(dt);
          if (this.busted) return;
        }
        motion.step(this, dt, input, 0, null, roomFree);
        missions.tickTimer(this, dt);
        return;
      }
      this.time += dt;
      this.clock = (this.clock + dt / 100) % 24;
      const p = this.player,
        v = this.vehicle,
        nearbyCars = this.carIndex.prepare(this.cars, v),
        forward = +!!input.up - +!!input.down,
        turn = vehicles.computeTurn(input, v, clamp);
      if (v?.heli) {
        vehicles.stepHelicopter(v, p, input, forward, turn, dt, {
          clearance: (x, z) => placement.landingFloor(this, v, x, z, nearbyCars({ x, z }, 5.2)),
          clamp,
        });
      } else if (v?.boat) {
        vehicles.stepBoat(v, p, input, forward, turn, dt, {
          dist,
          clamp,
          cars: this.cars,
          harborBoat: this.harborBoat,
          marine: this.marine,
        });
      } else if (v) {
        const old = { x: v.x, z: v.z, h: v.h, bike: v.bike },
          { dx, dz } = vehicles.stepRoadVehicle(v, input, forward, turn, dt, clamp);
        const impactSpeed = Math.abs(v.speed),
          contact = this.driveContact(v, dx, dz, nearbyCars);
        if (contact?.a && impactSpeed > 7) this.reportCrash();
        const pedestrian = collision.checkPedestrianHit(v, old, this.people);
        const officer =
          this.officer &&
          collision.hullGap(this.officer, v) < Math.min(0.32, collision.hullGap(this.officer, old));
        // Contact impulses may push the opposite bumper into another hull.
        // Reject residual penetration while allowing an embedded car to back out.
        const deeper = o =>
          o !== v &&
          Math.abs(o.x - v.x) < 5.2 &&
          Math.abs(o.z - v.z) < 5.2 &&
          collision.vehicleGap(v, o) < Math.min(-1e-6, collision.vehicleGap(old, o));
        if (
          !collision.clearHull(v, solids) ||
          pedestrian ||
          officer ||
          nearbyCars(v, 5.2).some(deeper) ||
          this.traffic.some(deeper)
        ) {
          if (pedestrian) this.reportCrash(true);
          v.x = old.x;
          v.z = old.z;
          v.h = old.h;
          v.speed = 0;
        }
        Object.assign(p, { x: v.x, z: v.z, h: v.h });
      } else motion.step(this, dt, input, viewH, nearbyCars, roomFree);
      this.streetTick(dt, nearbyCars);
      this.patrolTick(dt);
      missions.tickTimer(this, dt, 'Try the coastline time trial again from Jobs.');
    }
    // --- Save Serialization & Recovery ---

    save() {
      // v1 readers spawn at the same latitude on the beach. New readers
      // validate the optional offshore coordinate against the restored fleet.
      const offshore = !this.vehicle && !this.inside && this.player.x < -40.6;
      return {
        v: 1,
        inside: this.inside ? { ...this.inside } : null,
        money: this.money,
        done: this.done,
        found: this.found,
        clock: this.clock,
        player: { ...this.player, x: offshore ? -40.6 : this.player.x },
        ...(offshore ? { coastX: this.player.x } : {}),
        cars: this.cars.map(
          ({
            x,
            z,
            h,
            color,
            style,
            bike,
            cruiser,
            acquired,
            heli,
            alt,
            boat,
            policeBoat,
            fromHarbor,
            lightsOff,
          }) => ({
            x,
            z,
            h,
            color,
            style,
            bike,
            cruiser,
            acquired,
            heli,
            alt,
            boat,
            policeBoat,
            fromHarbor,
            lightsOff,
          })
        ),
        job: this.job ? { ...this.job } : null,
        fareHost: missions.saveHost(this),
        ...police.savePursuit(this),
      };
    }
    recoverHelicopter(v) {
      // Prefer the original pad. Search outward for a free landing site if
      // a persistent vehicle or a patrol is occupying it.
      for (let radius = 0; radius <= 450; radius += 5) {
        for (let dx = -radius; dx <= radius; dx += 5)
          for (let dz = -radius; dz <= radius; dz += 5) {
            if (Math.max(Math.abs(dx), Math.abs(dz)) !== radius) continue;
            const spot = { x: -24 + dx, z: 49 + dz };
            // A restored pedestrian on the pad is placed beside the craft
            // by the final on-foot validation, before play can resume.
            if (placement.landingFloor(this, v, spot.x, spot.z, this.cars, 0)) continue;
            Object.assign(v, spot, { h: 0, alt: 0, speed: 0, steer: 0 });
            if (this.vehicle === v) Object.assign(this.player, spot, { h: 0 });
            return;
          }
      }
    }
    restoreFleet(s) {
      if (!s || typeof s !== 'object' || s.v !== 1) return;
      this.money = Number.isFinite(s.money) ? Math.max(0, s.money) : 0;
      if (Number.isFinite(s.clock)) this.clock = ((s.clock % 24) + 24) % 24;
      const valid = (p, r) =>
        p && Number.isFinite(p.x) && Number.isFinite(p.z) && Number.isFinite(p.h) && allowed(p, r);
      const savedCars = Array.isArray(s.cars) ? s.cars : [];
      const carIds = this.cars.map(c => c.id);
      const stockCount = this.cars.length;
      this.cars.forEach((c, i) => {
        const p = savedCars[i];
        // A bike or a car parallel to a wall can legally be closer than 1.4 m.
        if (c.boat ? sea(p) && Number.isFinite(p.h) : valid(p, c.bike ? 0.35 : 0.4))
          Object.assign(c, {
            x: p.x,
            z: p.z,
            h: p.h,
            lightsOff: p.lightsOff === true,
            color: carColors.includes(p.color) ? p.color : c.color,
          });
      });
      for (let i = stockCount; i < savedCars.length; i++) {
        const p = savedCars[i];
        if (!p?.acquired) continue;
        if (
          p.heli &&
          Number.isFinite(p.alt) &&
          Number.isFinite(p.h) &&
          Number.isFinite(p.x) &&
          Number.isFinite(p.z) &&
          p.x >= -130 &&
          p.x <= 420 &&
          p.z >= -216 &&
          p.z <= 148
        ) {
          carIds[i] = this.cars.length;
          this.cars.push({
            ...car(this.cars.length, p.x, p.z, p.h, '#455668'),
            acquired: true,
            heli: true,
            alt: clamp(p.alt, 0, 75),
          });
          continue;
        }
        if (p.policeBoat && sea(p) && Number.isFinite(p.h)) {
          carIds[i] = this.cars.length;
          this.cars.push({
            ...car(this.cars.length, p.x, p.z, p.h, '#374f72'),
            acquired: true,
            policeBoat: true,
            boat: true,
            fromHarbor: !!p.fromHarbor,
          });
          continue;
        }
        if (p.heli || p.policeBoat || !valid(p, 0.35)) continue;
        carIds[i] = this.cars.length;
        this.cars.push({
          ...car(
            this.cars.length,
            p.x,
            p.z,
            p.h,
            carColors.includes(p.color) || p.color === '#455668' ? p.color : carColors[0],
            Number.isInteger(p.style) ? clamp(p.style, 0, 2) : 0
          ),
          acquired: true,
          bike: !!p.bike,
          cruiser: !!p.cruiser,
          lightsOff: p.lightsOff === true,
        });
      }
      const savedCarIdx = s.player?.car;
      const carIdx = Number.isInteger(savedCarIdx) ? carIds[savedCarIdx] : savedCarIdx;
      const validCarIdx =
        carIdx === null || (Number.isInteger(carIdx) && carIdx >= 0 && carIdx < this.cars.length);
      const targetCar = validCarIdx && carIdx !== null ? this.cars[carIdx] : null;
      if (
        validCarIdx &&
        (targetCar?.heli ||
          valid(s.player, targetCar?.bike ? 0.35 : 0.4) ||
          (targetCar?.boat && sea(s.player)))
      ) {
        const p = s.player;
        if (targetCar) {
          Object.assign(this.player, {
            x: targetCar.x,
            z: targetCar.z,
            h: targetCar.h,
            car: carIdx,
          });
        } else {
          Object.assign(this.player, { x: p.x, z: p.z, h: p.h, car: null });
        }
      }
      // Keep valid saved hulls in place. Repair duplicate positions without
      // dropping an ID, a passenger assignment or the occupied vehicle.
      const accepted = this.cars.some(c => c.fromHarbor) ? [] : [this.harborBoat];
      for (const v of [this.vehicle, ...this.cars.filter(c => c !== this.vehicle)]) {
        if (!v || v.heli) continue;
        if (
          (!v.boat && !collision.clearHull(v, solids)) ||
          accepted.some(o => dist(o, v) < 5.7 && collision.vehicleGap(v, o) < -1e-6)
        ) {
          if (v.boat) {
            search: for (let z = -210; z <= 141; z += 6)
              for (let x = -45; x >= -130; x -= 6) {
                if (
                  this.cars.some(c => c !== v && dist(c, { x, z }) < 5.7) ||
                  dist(this.harborBoat, { x, z }) < 5.7
                )
                  continue;
                Object.assign(v, { x, z, h: 0 });
                break search;
              }
          } else {
            const spot = placement.trafficSpot(this, v);
            if (spot) Object.assign(v, { x: spot.x, z: spot.z, h: spot.h });
          }
        }
        accepted.push(v);
      }
      this.syncDriver();
      // Legacy title-screen starts could abandon a flying helicopter offshore.
      for (const v of this.cars)
        if (
          v.heli &&
          ((v.alt > 0.05 && v !== this.vehicle) ||
            (v.alt < 3 && placement.landingFloor(this, v, v.x, v.z) > v.alt))
        )
          this.recoverHelicopter(v);
      return carIds;
    }
    restoreScene(s, carIds) {
      for (const c of this.traffic)
        if (
          (this.cars.some(v => !(v.heli && v.alt >= 3) && dist(v, c) < 4.65) ||
            (!this.vehicle && collision.hullGap(this.player, c) < 0.4)) &&
          !this.redeployTraffic(c)
        )
          this.deferTraffic(c);
      missions.restoreMissions(this, s, carIds);
      // Walking routes restart each day. Fixed mission hosts still constrain
      // invalid legacy landings, just as they do during live descent.
      for (const n of this.people)
        if (n.state === 'walk' && !placement.freeFoot(this, n, 0.32))
          placement.placePerson(this, n, n);
      for (const v of this.cars)
        if (v.heli && v.alt < 3 && placement.hitsPerson(this, v)) this.recoverHelicopter(v);
      if (
        this.player.car === null &&
        rooms.some(r => r.id === s.inside?.id) &&
        Number.isFinite(s.inside.x) &&
        Number.isFinite(s.inside.z)
      ) {
        this.inside = {
          id: s.inside.id,
          x: clamp(
            s.inside.x,
            s.inside.id === 'mall' ? -13.5 : -6.5,
            s.inside.id === 'mall' ? 13.5 : 6.5
          ),
          z: clamp(s.inside.z, -2.1, 4.7),
          h: Number.isFinite(s.inside.h) ? s.inside.h : 0,
          walk: 0,
        };
        if (!roomFree(this.inside.id, this.inside.x, this.inside.z))
          Object.assign(this.inside, { x: 0, z: 3.8 });
        Object.assign(this.player, { x: this.room.x, z: this.room.z });
      }
      if (!this.vehicle && !this.inside && !placement.freeFoot(this, this.player)) {
        const safe = placement.footSpot(this, { x: this.player.x, z: this.player.z });
        if (safe) Object.assign(this.player, safe);
      }
      if (this.cars.some(c => c.fromHarbor)) this.harborBoat = null;
      if (
        !this.vehicle &&
        !this.inside &&
        !s.busted &&
        s.player?.x === -40.6 &&
        Number.isFinite(s.player.z) &&
        Number.isFinite(s.coastX) &&
        motion.coast(s.coastX, s.player.z)
      ) {
        const point = { x: s.coastX, z: s.player.z };
        const blocked = v => collision.hullGap(point, v) < 0.4 - 1e-7;
        if (
          !this.cars.some(blocked) &&
          !this.traffic.some(blocked) &&
          !(this.harborBoat && blocked(this.harborBoat))
        ) {
          Object.assign(this.player, point);
          if (this.swimming) this.motion.swim = 1;
        }
      }
      police.restorePursuit(this, s, car);

      if (this.busted) {
        if (this.job) this.endJob();
        this.inside = null;
        if (this.vehicle || !placement.freeFoot(this, this.player)) {
          if (this.vehicle?.heli && this.vehicle.alt > 0.05) this.recoverHelicopter(this.vehicle);
          Object.assign(this.player, placement.footSpot(this, { x: 9.5, z: 32 }), {
            car: null,
            h: 0,
          });
        }
      }
      // Pedestrians respawn from their daily routes, not the save. Give
      // restored vehicles priority over these newly generated positions.
      for (const n of this.people)
        if (n.state !== 'riding' && !placement.freeFoot(this, n, 0.32))
          placement.placePerson(this, n, n);
      this.syncDriver();
    }
  }
  return {
    Game,
    clamp,
    dist,
    angle,
    seed,
    TAU,
    xs,
    zs,
    buildings,
    lots,
    props,
    stops,
    contracts,
    film,
    allowed,
    signal,
    garage,
    carColors,
    docks,
    rooms,
    displacedDriverRange: npc.displacedDriverRange,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = PC;
