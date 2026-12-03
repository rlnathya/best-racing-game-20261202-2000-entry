// MONSOON GP — player: the four drivable cars and the driving physics.
// Gas, brake, steering, drift-to-boost, boost pads, slipstream, off-road
// slowdown and collisions. Pure logic: no DOM, no canvas.
// SPDX-License-Identifier: MIT
import { SEG_LEN, ROAD_HALF, segmentAt } from './track.js';

/** The four cars the player can pick on the menu. */
export const CARS = {
  comet: {
    id: 'comet', name: 'COMET', color: '#ffcf3f', dark: '#c79a12',
    topSpeed: 8800, accel: 5200, brake: 12000, grip: 0.82, drift: 1.18,
    desc: 'Top speed tertinggi, grip rendah — liar di tikungan.',
  },
  turtle: {
    id: 'turtle', name: 'TURTLE', color: '#37c871', dark: '#1d7a3e',
    topSpeed: 7800, accel: 5600, brake: 13500, grip: 1.28, drift: 0.9,
    desc: 'Grip tinggi, stabil — paling mudah dikendalikan.',
  },
  falcon: {
    id: 'falcon', name: 'FALCON', color: '#3fa9ff', dark: '#1d5fa8',
    topSpeed: 8200, accel: 7400, brake: 12500, grip: 1.0, drift: 1.0,
    desc: 'Akselerasi tercepat — melesat keluar tikungan.',
  },
  storm: {
    id: 'storm', name: 'STORM', color: '#ff5f6d', dark: '#a82a36',
    topSpeed: 8400, accel: 6200, brake: 12500, grip: 1.06, drift: 1.06,
    desc: 'Seimbang di semua cuaca — pilihan aman.',
  },
};
export const CAR_LIST = [CARS.comet, CARS.turtle, CARS.falcon, CARS.storm];

/** Display speed in km/h: world units are treated as centimetres x4. */
export function kmh(speed) {
  return Math.round(speed * 0.04);
}

/** A fresh player car at the back of the grid. */
export function createPlayer(carId) {
  const car = CARS[carId] || CARS.storm;
  return {
    kind: 'player',
    car,
    name: 'YOU',
    color: car.color,
    dark: car.dark,
    x: 0,            // lateral position, road half-widths (-1..1 is asphalt)
    z: 0,            // distance along the track
    speed: 0,
    lap: 1,
    lapStart: 0,
    lapTimes: [],
    bestLap: null,
    boost: 35,       // boost meter 0..100 (starts partly charged)
    boosting: 0,     // seconds of boost left
    drifting: false,
    driftHeld: false,
    wasDrifting: false,
    offRoad: false,
    slipstreaming: false,
    finishTime: null,
    finished: false,
    touching: new Set(), // rival names currently overlapping (one count per shunt)
    onPad: false,
  };
}

/**
 * One physics step for the player. `race` carries the track, the rivals,
 * the weather grip, the stats and the event list the main loop drains for
 * sounds and toasts. `input` is { up, down, left, right, drift, boost }.
 * `dt` is seconds (fixed 1/60 in the game loop and the harness).
 */
export function updatePlayer(race, input, dt) {
  const p = race.player;
  const car = p.car;
  const track = race.track;
  const grip = race.weather.grip;
  const seg = segmentAt(track, p.z);

  const wasBoosting = p.boosting > 0;
  const topSpeed = car.topSpeed * (p.boosting > 0 ? 1.38 : 1) * (1 - (1 - grip) * 0.12);
  const speedRatio = Math.min(1, p.speed / car.topSpeed);

  // --- longitudinal: gas, brake, coast, off-road drag ---
  if (input.up) p.speed += car.accel * dt;
  else if (input.down) p.speed -= car.brake * dt;
  else p.speed -= (car.topSpeed / 6) * dt;

  p.offRoad = Math.abs(p.x) > 1.02;
  if (p.offRoad) {
    // Off-road drag is strong but weaker than full gas, so a driver who
    // runs wide can always crawl back onto the asphalt.
    p.speed -= (car.topSpeed / 2.2) * dt;
    race.stats.offRoadTime += dt;
    if (p.speed > car.topSpeed * 0.45) p.speed = Math.max(car.topSpeed * 0.45, p.speed - car.topSpeed * dt);
  }

  // --- steering: scales with speed, stronger while drifting ---
  const steer = 2.4 * speedRatio * (p.drifting ? 1.7 : 1);
  if (input.left) p.x -= steer * dt;
  if (input.right) p.x += steer * dt;

  // --- the corner pushes the car outwards; braking early pays ---
  // Centrifugal force grows with speed squared, so slowing before a
  // corner genuinely helps hold the line; grip resists it.
  const centrifugal = 0.45 * speedRatio * speedRatio * seg.curve / car.grip;
  p.x -= centrifugal * dt;

  // --- drift: hold SPACE while turning at speed; it charges the boost ---
  const turning = input.left || input.right;
  p.drifting = Boolean(input.drift && turning && speedRatio > 0.35 && !p.offRoad);
  if (p.drifting) {
    p.speed -= car.topSpeed * 0.22 * dt; // drift scrubs a little speed
    p.boost = Math.min(100, p.boost + (11 + Math.abs(seg.curve) * 2.2) * car.drift * dt);
    race.stats.driftTime += dt;
    if (race.time - (race.lastSkidAt || -9) > 0.28) {
      race.lastSkidAt = race.time;
      race.events.push('skid');
    }
  }
  // Releasing a charged drift at the end of a corner fires a mini-boost.
  if (p.wasDrifting && !p.drifting && p.boost >= 25 && p.speed > car.topSpeed * 0.3) {
    p.boosting = Math.max(p.boosting, 1.0);
    p.boost = Math.max(0, p.boost - 25);
    race.events.push('boost');
    race.stats.boostUses++;
  }
  p.wasDrifting = p.drifting;

  // --- boost: hold SHIFT / click while the meter has charge ---
  if (input.boost && p.boost > 0 && !p.offRoad) {
    if (!wasBoosting && p.boosting <= 0) {
      race.events.push('boost');
      race.stats.boostUses++;
    }
    p.boosting = Math.max(p.boosting, 0.25);
    p.boost = Math.max(0, p.boost - 42 * dt);
  }
  if (p.boosting > 0) p.boosting -= dt;

  // --- boost pads on the road ---
  if (seg.boostPad) {
    if (!p.onPad) {
      p.onPad = true;
      p.boost = Math.min(100, p.boost + 22);
      p.speed = Math.min(topSpeed, p.speed + 420);
      race.stats.padsHit++;
      race.events.push('pad');
    }
  } else {
    p.onPad = false;
  }

  // --- slipstream: tuck in behind a rival to gain speed and charge ---
  p.slipstreaming = false;
  for (const r of race.rivals) {
    if (r.finished) continue;
    const dz = (r.z - p.z + track.length) % track.length;
    if (dz > 200 && dz < 3600 && Math.abs(r.x - p.x) < 0.32) {
      p.slipstreaming = true;
      p.speed += 900 * dt;
      p.boost = Math.min(100, p.boost + 8 * dt);
      race.stats.slipTime += dt;
      break;
    }
  }

  // --- collisions with rivals: both cars lose speed, both get shoved ---
  for (const r of race.rivals) {
    if (r.finished) continue;
    const dz = Math.abs(((r.z - p.z + track.length) % track.length + track.length / 2) % track.length - track.length / 2);
    if (dz < 480 && Math.abs(r.x - p.x) < 0.3) {
      if (!p.touching.has(r.name)) {
        p.touching.add(r.name);
        race.stats.collisions++;
        race.stats.lapCollisions++;
        race.events.push('collision');
      }
      // Both cars scrub speed while they overlap; the player is capped
      // just under the rival's speed so a shunt costs real momentum.
      p.speed = Math.min(p.speed * 0.985, Math.max(0, r.speed * 0.94));
      r.speed *= 0.995;
      const shove = p.x < r.x ? -1 : 1;
      p.x += shove * 0.42 * dt;
      r.x -= shove * 0.36 * dt;
    } else {
      p.touching.delete(r.name);
    }
  }

  // --- clamp and advance (z wraps around the loop) ---
  if (p.speed < 0) p.speed = 0;
  if (p.speed > topSpeed) p.speed = topSpeed;
  p.x = Math.max(-3, Math.min(3, p.x));
  p.z += p.speed * dt;
  if (p.z >= track.length) p.z -= track.length;
  if (p.speed * 0.04 > race.stats.topKmh) race.stats.topKmh = Math.round(p.speed * 0.04);
}
