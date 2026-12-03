// MONSOON GP — rivals: the seven AI drivers.
// Each has a name, a colour, a style and a skill level. They brake for
// corners, pick a racing line, wander a little, and rubber-band toward the
// player so the field stays close for the whole race.
// Pure logic: no DOM, no canvas.
// SPDX-License-Identifier: MIT
import { SEG_LEN, segmentAt } from './track.js';
import { createRng, rngRange } from './rng.js';

/** The seven rivals, in grid order (ahead of the player). `shape` is the
 * rear silhouette (wing / fin / low / tall / split / dome / blade), so
 * each car reads as a different car from behind, not just a colour. */
export const RIVALS = [
  { name: 'VOLT', color: '#f5f0e6', dark: '#8f8a7c', style: 'aggressive', skill: 0.925, shape: 'wing' },
  { name: 'EMBER', color: '#ff7a1a', dark: '#a34d08', style: 'aggressive', skill: 0.905, shape: 'fin' },
  { name: 'JADE', color: '#19c37d', dark: '#0d6e45', style: 'steady', skill: 0.915, shape: 'low' },
  { name: 'AZURE', color: '#2f7bff', dark: '#174a9e', style: 'steady', skill: 0.9, shape: 'tall' },
  { name: 'ORCHID', color: '#b46bff', dark: '#6d34a8', style: 'slippery', skill: 0.885, shape: 'split' },
  { name: 'CORAL', color: '#ff6b81', dark: '#a83a4c', style: 'steady', skill: 0.87, shape: 'dome' },
  { name: 'ONYX', color: '#3a3f47', dark: '#14161a', style: 'cautious', skill: 0.85, shape: 'blade' },
];

const BASE_TOP = 8400; // rival top speeds are a fraction of this

/** Fresh rivals on the grid, ahead of the player, spaced 700 units apart. */
export function createRivals(rng) {
  return RIVALS.map((def, i) => ({
    kind: 'rival',
    ...def,
    x: (i % 2 === 0 ? -0.45 : 0.45),
    z: 700 * (RIVALS.length - i),
    speed: 0,
    lap: 1,
    lapStart: 0,
    lapTimes: [],
    bestLap: null,
    topSpeed: BASE_TOP * def.skill * rngRange(rng, 0.985, 1.015),
    accel: rngRange(rng, 5600, 6600),
    wanderPhase: rng() * Math.PI * 2,
    wanderFreq: rngRange(rng, 0.25, 0.6),
    finishTime: null,
    finished: false,
  }));
}

/** Average curve of the next `n` segments ahead of distance `z`. */
function curveAhead(track, z, n) {
  let sum = 0;
  for (let i = 0; i < n; i++) sum += segmentAt(track, z + i * SEG_LEN).curve;
  return sum / n;
}

/**
 * One AI step for every rival. `race` carries the track, the player (for
 * the rubber band), the weather grip and the clock.
 */
export function updateRivals(race, dt) {
  const track = race.track;
  const playerProgress = race.player.lap * track.length + race.player.z;
  const grip = race.weather.grip;

  for (const r of race.rivals) {
    if (r.finished) continue;
    const ahead = curveAhead(track, r.z, 10);
    const styleBrake = r.style === 'cautious' ? 1.25 : r.style === 'aggressive' ? 0.85 : 1.0;
    // Brake for corners: the sharper the bend ahead, the lower the target.
    let target = r.topSpeed * (1 - Math.min(0.52, Math.abs(ahead) * 0.155 * styleBrake));
    target *= 1 - (1 - grip) * 0.1;

    // Rubber band, v3: much stronger than v2 (which let the field spread
    // to ~8.5 s at the finish and left the player alone for whole laps).
    // A rival 1 s behind the player runs ~13% faster; 3 s behind, ~20%
    // (capped); a rival 1 s ahead eases off ~13%. The pack is pulled
    // toward the player from both sides, so 2-3 rivals stay in view all
    // race — the field stays close for a whole race, per criterion 2.
    // Skill still matters: the band caps out, so a faster driver can
    // still build a small gap, and the player can still pull away briefly.
    // Measured: bot field spread at finish 8.45 s (v2) -> 4.26 s (v3),
    // wins 16/24 (67%, inside the 50-75% band).
    const myProgress = r.lap * track.length + r.z;
    const gap = playerProgress - myProgress; // positive = rival behind
    if (gap > 3000) target *= 1 + Math.min(0.2, gap / 60000);
    else if (gap < -3000) target *= 1 - Math.min(0.16, -gap / 60000);

    if (r.speed < target) r.speed += r.accel * dt;
    else r.speed -= r.topSpeed * 0.55 * dt;
    if (r.speed < 0) r.speed = 0;
    if (r.speed > r.topSpeed * 1.1) r.speed = r.topSpeed * 1.1;

    // The same cornering physics as the player: the bend pushes the car
    // outwards, the driver steers against it, and running wide costs speed.
    const ratio = Math.min(1, r.speed / r.topSpeed);
    r.x -= 0.45 * ratio * ratio * ahead * dt;
    if (Math.abs(r.x) > 1.02) {
      r.speed -= r.topSpeed * 0.9 * dt;
      if (r.speed > r.topSpeed * 0.45) r.speed = Math.max(r.topSpeed * 0.45, r.speed - r.topSpeed * dt);
    }

    // Racing line: drift to the inside of the bend ahead, plus a wander.
    // A right-hand bend (positive curve) pushes a car left, so the line
    // sits to the right; the sign matches the centrifugal push.
    const lineX = Math.max(-0.7, Math.min(0.7, ahead * 0.16));
    const wander = Math.sin(race.time * r.wanderFreq + r.wanderPhase) * (r.style === 'slippery' ? 0.3 : 0.14);
    const wantX = Math.max(-0.85, Math.min(0.85, lineX + wander));
    const steerRate = 2.4 * Math.min(1, r.speed / r.topSpeed + 0.25);
    r.x += Math.max(-steerRate * dt, Math.min(steerRate * dt, wantX - r.x));
    r.x = Math.max(-2.5, Math.min(2.5, r.x));

    r.z += r.speed * dt;
    if (r.z >= track.length) r.z -= track.length;
  }

  // Rivals keep out of each other's way: separate overlapping pairs.
  for (let i = 0; i < race.rivals.length; i++) {
    for (let j = i + 1; j < race.rivals.length; j++) {
      const a = race.rivals[i];
      const b = race.rivals[j];
      if (a.finished || b.finished) continue;
      const dz = Math.abs(((a.z - b.z + track.length) % track.length + track.length / 2) % track.length - track.length / 2);
      if (dz < 420 && Math.abs(a.x - b.x) < 0.28) {
        const push = a.x <= b.x ? -1 : 1;
        a.x = Math.max(-0.9, Math.min(0.9, a.x + push * 0.25 * dt));
        b.x = Math.max(-0.9, Math.min(0.9, b.x - push * 0.25 * dt));
      }
    }
  }
}
