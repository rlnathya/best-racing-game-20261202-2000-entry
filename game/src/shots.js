// MONSOON GP — shots: stage the four screenshot scenes deterministically.
// Each shot builds the same race the player drives, then freezes it in a
// dramatic moment: grid + lights, rain drift, dusk-storm overtake, finish.
// The main loop renders the staged race and sets window.__shotReady.
// SPDX-License-Identifier: MIT
import { createRace, recomputePositions, weatherForLap } from './race.js';
import { SEG_LEN } from './track.js';

export const SHOT_NAMES = ['cover', 'race', 'boost', 'finish'];

/** Place rivals around the player so the player sits at `wantPos` (1..8). */
function placeRivalsForPosition(race, wantPos) {
  const p = race.player;
  const len = race.track.length;
  const ahead = wantPos - 1;
  const pProg = (p.lap - 1) * len + p.z;
  let ai = 0;
  for (const r of race.rivals) {
    r.lap = p.lap;
    if (ai < ahead) {
      // Ahead of the player, spread out.
      r.z = (p.z + 2200 + ai * 3400) % len;
      if (r.z < p.z) r.lap = p.lap + 0; // same lap, z wrapped — progress handles it
      r.x = ai % 2 === 0 ? -0.4 : 0.45;
    } else {
      const behind = ai - ahead;
      r.z = (p.z - 2600 - behind * 3600 + len) % len;
      r.x = behind % 2 === 0 ? 0.4 : -0.45;
    }
    r.speed = 6200 + ai * 180;
    ai++;
  }
  recomputePositions(race);
  // If the spread did not land exactly, nudge the nearest rivals.
  let guard = 0;
  while (race.player.position !== wantPos && guard < 12) {
    guard++;
    const sorted = [...race.rivals].sort((a, b) => {
      const pa = (a.lap - 1) * len + a.z;
      const pb = (b.lap - 1) * len + b.z;
      return pb - pa;
    });
    if (race.player.position > wantPos) {
      // Too far back: move the rival just ahead of the player behind.
      const justAhead = sorted.find((r) => (r.lap - 1) * len + r.z > pProg);
      if (!justAhead) break;
      justAhead.z = (p.z - 3000 + len) % len;
      justAhead.lap = p.lap;
    } else {
      const justBehind = [...sorted].reverse().find((r) => (r.lap - 1) * len + r.z < pProg);
      if (!justBehind) break;
      justBehind.z = (p.z + 2500) % len;
      justBehind.lap = p.lap;
    }
    recomputePositions(race);
  }
}

/**
 * Build and stage one shot. Returns the staged race; the caller renders it
 * and sets window.__shotReady = true.
 */
export function stageShot(name, seed = 1) {
  const race = createRace(seed, 'gp', 'storm');
  const p = race.player;
  const len = race.track.length;

  if (name === 'cover') {
    // Grid start, all three lights about to go out, volcano + sea behind.
    // The race state stays on the grid (z=0, P8); the renderer pulls the
    // camera 3000 units back (race.camZOff) so the finish gantry and the
    // checkered line are visible ahead of the grid.
    race.phase = 'countdown';
    race.countdown = 0.95;
    race.countdownStage = 1;
    race.time = 0;
    race.camZOff = -3000;
    p.z = 0;
    p.x = 0;
    p.speed = 0;
    p.boost = 35;
    race.rivals.forEach((r, i) => {
      r.z = 700 * (7 - i);
      r.x = i % 2 === 0 ? -0.45 : 0.45;
      r.speed = 0;
    });
    recomputePositions(race);
    return race;
  }

  if (name === 'race') {
    // Lap 2, rain, drifting through the Volcano Hairpin at P4 — staged
    // just before the hairpin entry so the yellow brake-zone chevrons
    // are on the road ahead and the BRAKE! cue is lit.
    race.phase = 'racing';
    race.time = 68.4;
    p.lap = 2;
    p.lapStart = 56.2;
    p.lapTimes = [34.2];
    p.bestLap = 34.2;
    p.z = 312 * SEG_LEN + 100;
    p.x = -0.55;
    p.speed = 5200;
    p.boost = 62;
    p.drifting = true;
    p.offRoad = false;
    race.weather = weatherForLap(2);
    race.brakeCue = true;
    race.stats.driftTime = 6.4;
    race.stats.overtakes = 4;
    race.sectorStart = 56.2; // S1 started at the lap line
    race.currentSector = 0;
    // Pre-laid smoke and skid marks so the drift reads in the frozen frame.
    for (let i = 0; i < 10; i++) {
      race.smoke.push({ x: p.x - 0.4, z: p.z - 120 - i * 160, life: 1 - i * 0.08 });
      race.smoke.push({ x: p.x + 0.4, z: p.z - 120 - i * 160, life: 1 - i * 0.08 });
      race.skidMarks.push({ x: p.x - 0.38, z: p.z - i * 200, life: 1 - i * 0.06 });
      race.skidMarks.push({ x: p.x + 0.38, z: p.z - i * 200, life: 1 - i * 0.06 });
    }
    placeRivalsForPosition(race, 4);
    // v3: a PACK, not a spread — three rivals bunched just ahead in the
    // hairpin, close enough to duel. The nearest is 0.25 s up the road,
    // so the DUEL chip and the live GAP both read in the frame.
    const pack = [...race.rivals]
      .filter((r) => r.position < p.position)
      .sort((a, b) => a.position - b.position);
    // 2200+ units up the road: the nearest rival sits clear of the
    // player car instead of hiding behind it (v3 first cut put it at
    // 1300 and it merged with the player's roof).
    const packZ = [2200, 3200, 4300];
    const packX = [-0.45, 0.4, -0.1];
    pack.forEach((r, i) => {
      r.z = (p.z + packZ[i]) % len;
      r.x = packX[i];
      r.lap = p.lap;
    });
    recomputePositions(race);
    const nearest = pack[0];
    p.dueling = true;
    p.duelGap = 0.42;
    p.duelName = nearest ? nearest.name : 'VOLT';
    race.lastDuelAt = race.time;
    p.slipstreaming = true; // tucked in behind the pack: SLIPSTREAM chip
    race.gapAheadSec = 0.42;
    race.gapBehindSec = 0.5;
    return race;
  }

  if (name === 'boost') {
    // Lap 3, dusk storm, boost pad, side-by-side overtake for P2.
    // The player sits ON the boost pad (742-756) so the cyan chevrons
    // stretch up the road ahead, and the leader sits alongside on the
    // left — a pass in progress, not a shunt, with the DUEL chip lit.
    race.phase = 'racing';
    race.time = 142.7;
    p.lap = 3;
    p.lapStart = 104.6;
    p.lapTimes = [34.2, 41.8];
    p.bestLap = 34.2;
    p.z = 744 * SEG_LEN;
    p.x = 0.3;
    p.speed = 7900;
    p.boost = 78;
    p.boosting = 1.4;
    p.offRoad = false;
    race.weather = weatherForLap(3);
    race.flash = 0.3;
    race.stats.driftTime = 11.2;
    race.stats.overtakes = 6;
    race.stats.padsHit = 3;
    race.currentSector = 2;
    race.sectorStart = 130.0; // entered the Esses 12.7 s ago
    race.sectorSplits = [
      { sector: 'VOLCANO HAIRPIN', time: 24.6, delta: -0.8 },
    ];
    placeRivalsForPosition(race, 2);
    // The leader alongside on the left, half a car-length up the road:
    // both cars whole, both visible, clearly racing each other.
    const ahead = race.rivals.find((r) => r.position === 1);
    if (ahead) {
      ahead.x = -0.35;
      ahead.z = (p.z + 1800) % len;
      ahead.lap = p.lap;
    }
    for (const r of race.rivals) {
      if (r === ahead) continue;
      const dz = (r.z - p.z + len) % len;
      if (dz > 0 && dz < 5000 && Math.abs(r.x - p.x) < 0.8) {
        r.x = r.x > 0 ? -0.85 : 0.85;
      }
    }
    p.dueling = true; // 0.23 s behind the leader: DUEL chip shows
    p.duelGap = 0.23;
    p.duelName = ahead ? ahead.name : 'VOLT';
    race.lastDuelAt = race.time;
    p.slipstreaming = false; // alongside, not tucked in — the duel is the story
    race.gapAheadSec = 0.23;
    race.gapBehindSec = 0.3;
    recomputePositions(race);
    return race;
  }

  // finish: the results screen over the finish line, P1 by 0.42s.
  race.phase = 'finished';
  race.time = 118.6;
  p.lap = 3;
  p.lapStart = 79.7;
  p.lapTimes = [33.8, 40.1, 38.9];
  p.bestLap = 33.8;
  p.z = len - 320; // gantry just ahead
  p.x = 0.1;
  p.speed = 1200;
  p.finished = true;
  p.finishTime = 118.6;
  race.weather = weatherForLap(3);
  race.featsUnlocked = ['first-blood', 'brake-master', 'drift-king', 'podium', 'champion', 'speed-demon'];
  race.sectorSplits = [
    { sector: 'PALM STRAIGHT', time: 12.1, delta: null },
    { sector: 'VOLCANO HAIRPIN', time: 11.4, delta: -0.3 },
    { sector: 'LIGHTHOUSE ESSES', time: 10.3, delta: -0.5 },
  ];
  race.currentSector = 0;
  race.sectorStart = 118.6;
  race.gapAheadSec = null;
  race.gapBehindSec = 0.4;
  race.results = {
    position: 1,
    total: 8,
    totalTime: 118.6,
    bestLap: 33.8,
    lapTimes: [33.8, 40.1, 38.9],
    margin: 0.42,
    order: [
      { name: 'YOU', color: '#ff5f6d', time: 118.6, lap: 4 },
      { name: 'VOLT', color: '#f5f0e6', time: 119.02, lap: 4 },
      { name: 'EMBER', color: '#ff7a1a', time: 120.4, lap: 4 },
      { name: 'JADE', color: '#19c37d', time: 121.9, lap: 4 },
      { name: 'AZURE', color: '#2f7bff', time: 123.5, lap: 4 },
      { name: 'ORCHID', color: '#b46bff', time: 125.1, lap: 4 },
      { name: 'CORAL', color: '#ff6b81', time: 126.8, lap: 4 },
      { name: 'ONYX', color: '#3a3f47', time: 128.3, lap: 4 },
    ],
  };
  race.rivals.forEach((r, i) => {
    r.z = (p.z + 800 + i * 900) % len;
    r.x = i % 2 === 0 ? -0.4 : 0.4;
    r.speed = 900;
  });
  recomputePositions(race);
  return race;
}
