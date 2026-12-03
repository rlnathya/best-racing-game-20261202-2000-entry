// MONSOON GP — race: the race itself. State, lap logic, weather per lap,
// positions, results and the per-step driver the loop and the harness share.
// Pure logic: no DOM, no canvas.
// SPDX-License-Identifier: MIT
import { buildTrack, segmentAt, sectorAt, sectorIndexAt } from './track.js';
import { createPlayer, updatePlayer } from './player.js';
import { createRivals, updateRivals } from './rivals.js';
import { createRng } from './rng.js';
import { checkFeats } from './feats.js';

/** Laps in a Grand Prix (and in a Time Trial run). */
export const TOTAL_LAPS = 3;

/** Weather per lap: the same circuit plays three different ways. */
export function weatherForLap(lap) {
  if (lap <= 1) return { lap: 1, name: 'SUNNY', grip: 1.0, rain: false, storm: false };
  if (lap === 2) return { lap: 2, name: 'RAIN', grip: 0.85, rain: true, storm: false };
  return { lap: 3, name: 'DUSK STORM', grip: 0.78, rain: true, storm: true };
}

/** Race progress of one car, in world units (lap-aware). */
export function progressOf(car, length) {
  return (car.lap - 1) * length + car.z;
}

/** Fresh race stats. */
function freshStats() {
  return {
    overtakes: 0,
    overtakesThisLap: 0,
    maxOvertakesInLap: 0,
    driftTime: 0,
    slipTime: 0,
    collisions: 0,
    lapCollisions: 0,
    cleanLaps: 0,
    boostUses: 0,
    padsHit: 0,
    perfectBrakes: 0,
    nearMisses: 0,
    offRoadTime: 0,
    topKmh: 0,
    hairpinDrift: false,
    duelTime: 0,         // seconds spent duelling a rival within 0.7 s
    overtakeBoosts: 0,   // passes that paid an OVERTAKE BOOST
    shortcuts: 0,        // hairpin cuts completed
    shortcutTime: 0,     // seconds riding the shortcut dirt
    ledEndOfLap2: false,
    ledEndOfLap3: false,
    endOfLap1Position: null,
    wasLast: false,
  };
}

/**
 * A fresh race. mode 'gp' = 3 laps against 7 rivals; 'tt' = solo time
 * trial. The player always starts at the back of the grid (P8).
 */
export function createRace(seed, mode = 'gp', carId = 'storm') {
  const rng = createRng(seed);
  const track = buildTrack(seed);
  const race = {
    seed,
    mode,
    track,
    rng,
    player: createPlayer(carId),
    rivals: mode === 'tt' ? [] : createRivals(rng),
    phase: 'countdown', // countdown -> racing -> finished
    countdown: 3.6,
    countdownStage: 4, // 3, 2, 1, 0 = GO (drives the beeps)
    time: 0,
    weather: weatherForLap(1),
    stats: freshStats(),
    events: [],
    featsUnlocked: [],
    positions: [],
    results: null,
    flash: 0, // lightning flash, 0..1 (decays)
    nextThunder: 8,
    lastSkidAt: -9,
    lastSmokeAt: -9,
    smoke: [],      // tyre-smoke puffs {x, z, life} while drifting
    skidMarks: [],  // fading skid trails {x, z, life} while drifting
    sparks: [],     // collision sparks {x, z, life, seed}
    shake: 0,       // camera shake 0..1 (boost jolt, collision jolt)
    brakeCue: false, // HUD "BRAKE!" while approaching a corner too fast
    // (recomputed every physics step in updatePlayer; false on the grid)
    brakeArm: null,  // {zone, lap} while a perfect-brake attempt is live
    lastOvertake: null, // {from, to} of the latest position gain
    lastDuelAt: -99, // race.time of the last step spent duelling
    gapAheadSec: null, // seconds to the car ahead (live GAP HUD)
    gapBehindSec: null, // seconds to the car behind
    currentSector: 0, // sector index the player is in (0..2)
    sectorStart: 0,   // race.time when the current sector started
    sectorSplits: [], // {sector, time, delta} per completed sector
    bestSectors: [null, null, null], // best time per sector
  };
  recomputePositions(race);
  return race;
}

/** Sort every car by progress; store 1-based positions on each car. */
export function recomputePositions(race) {
  const all = [race.player, ...race.rivals];
  const length = race.track.length;
  const sorted = [...all].sort((a, b) => progressOf(b, length) - progressOf(a, length));
  for (let i = 0; i < sorted.length; i++) sorted[i].position = i + 1;
  race.positions = sorted.map((c) => ({ name: c.name, position: c.position, lap: c.lap }));
  return race.player.position;
}

/** The player crossing the start/finish line. */
function onPlayerLapCross(race) {
  const p = race.player;
  p.lap++;
  const lapTime = race.time - p.lapStart;
  p.lapStart = race.time;
  p.lapTimes.push(lapTime);
  if (p.bestLap == null || lapTime < p.bestLap) p.bestLap = lapTime;

  race.stats.maxOvertakesInLap = Math.max(race.stats.maxOvertakesInLap, race.stats.overtakesThisLap);
  race.stats.overtakesThisLap = 0;
  if (race.stats.lapCollisions === 0) race.stats.cleanLaps++;
  race.stats.lapCollisions = 0;

  if (p.lap === 2) {
    race.stats.endOfLap1Position = p.position;
    race.events.push('lap');
    race.weather = weatherForLap(2);
    race.events.push('weather-rain');
  } else if (p.lap === 3) {
    race.stats.ledEndOfLap2 = p.position === 1;
    race.events.push('lap');
    race.events.push('final-lap');
    race.weather = weatherForLap(3);
    race.events.push('weather-storm');
  } else if (p.lap > TOTAL_LAPS) {
    race.stats.ledEndOfLap3 = p.position === 1;
    finishRace(race);
  } else {
    race.events.push('lap');
  }
}

/** The player crossed the line after lap 3: work out the results. */
function finishRace(race) {
  race.phase = 'finished';
  race.player.finished = true;
  race.player.finishTime = race.time;
  const length = race.track.length;
  const all = [race.player, ...race.rivals];
  const sorted = [...all].sort((a, b) => {
    const fa = a.finished ? a.finishTime : Infinity;
    const fb = b.finished ? b.finishTime : Infinity;
    if (fa !== fb) return fa - fb;
    return progressOf(b, length) - progressOf(a, length);
  });
  const myIndex = sorted.indexOf(race.player);
  let margin = null;
  if (myIndex === 0 && sorted.length > 1) {
    const second = sorted[1];
    margin = second.finished ? second.finishTime - race.player.finishTime : null;
  }
  race.results = {
    position: myIndex + 1,
    total: sorted.length,
    totalTime: race.time,
    bestLap: race.player.bestLap,
    lapTimes: [...race.player.lapTimes],
    margin,
    order: sorted.map((c) => ({ name: c.name, color: c.color, time: c.finished ? c.finishTime : null, lap: c.lap })),
  };
  race.events.push('finish');
  checkFeats(race);
}

/**
 * One step of the race. During the countdown the cars hold still and the
 * timer ticks; while racing the player and the rivals move, laps are
 * counted and feats are checked. `input` is { up, down, left, right,
 * drift, boost }. Returns nothing; the caller drains race.events.
 */
export function stepRace(race, input, dt) {
  if (race.phase === 'finished') return;

  if (race.phase === 'countdown') {
    race.countdown -= dt;
    const stage = Math.ceil(race.countdown);
    if (stage < race.countdownStage && stage >= 0) {
      race.countdownStage = stage;
      race.events.push(stage === 0 ? 'go' : 'beep');
    }
    if (race.countdown <= 0) {
      race.phase = 'racing';
      race.events.push('engine');
    }
    return;
  }

  race.time += dt;
  const p = race.player;
  const posBefore = p.position;
  const prevZ = p.z;
  const prevRivalZ = race.rivals.map((r) => r.z);

  updatePlayer(race, input, dt);
  updateRivals(race, dt);

  if (p.z < prevZ) onPlayerLapCross(race);
  race.rivals.forEach((r, i) => {
    if (r.z < prevRivalZ[i] && !r.finished) {
      r.lap++;
      const lapTime = race.time - r.lapStart;
      r.lapStart = race.time;
      r.lapTimes.push(lapTime);
      if (r.bestLap == null || lapTime < r.bestLap) r.bestLap = lapTime;
      if (r.lap > TOTAL_LAPS) {
        r.finished = true;
        r.finishTime = race.time;
      }
    }
  });

  recomputePositions(race);
  if (race.phase !== 'finished' && p.position < posBefore) {
    const gained = posBefore - p.position;
    race.stats.overtakes += gained;
    race.stats.overtakesThisLap += gained;
    race.lastOvertake = { from: posBefore, to: p.position };
    // OVERTAKE BOOST: the pass lands within 1.5 s of a duel — the driver
    // was right on the rival's bumper, so the pass itself fires a short
    // boost (the duel is latched, because at the exact moment of the pass
    // the rival is already alongside, not ahead any more).
    if (race.time - race.lastDuelAt < 1.5) {
      p.boosting = Math.max(p.boosting, 1.2);
      p.boost = Math.min(100, p.boost + 15);
      race.stats.overtakeBoosts++;
      race.events.push('overtake');
      race.events.push('duel-boost');
    } else {
      race.events.push('overtake');
    }
  }
  if (p.position === race.rivals.length + 1) race.stats.wasLast = true;

  // Live GAP: seconds to the car directly ahead and directly behind, so
  // the driver always sees how close the fight is.
  if (race.rivals.length > 0) {
    const myProg = progressOf(p, race.track.length);
    let ahead = null, behind = null;
    for (const c of race.rivals) {
      if (c.finished) continue;
      const d = progressOf(c, race.track.length) - myProg;
      if (d > 0 && (ahead == null || d < ahead)) ahead = d;
      if (d < 0 && (behind == null || d > behind)) behind = d;
    }
    const ref = Math.max(1500, p.speed);
    race.gapAheadSec = ahead == null ? null : ahead / ref;
    race.gapBehindSec = behind == null ? null : -behind / ref;
  } else {
    race.gapAheadSec = null;
    race.gapBehindSec = null;
  }

  // Sector splits: crossing into a new sector banks the time spent in
  // the one just left, against the best time for that sector.
  if (race.phase === 'racing') {
    const si = sectorIndexAt(race.track, p.z);
    if (si !== race.currentSector) {
      const spent = race.time - race.sectorStart;
      const prev = race.currentSector;
      const best = race.bestSectors[prev];
      race.sectorSplits.push({
        sector: race.track.sectors[prev].name,
        time: spent,
        delta: best == null ? null : spent - best,
      });
      if (race.sectorSplits.length > 6) race.sectorSplits.shift();
      if (best == null || spent < best) race.bestSectors[prev] = spent;
      race.currentSector = si;
      race.sectorStart = race.time;
    }
  }

  // Hairpin hero: drifting inside the Volcano Hairpin sector.
  if (p.drifting && sectorAt(race.track, p.z) === 'VOLCANO HAIRPIN') {
    race.stats.hairpinDrift = true;
  }

  // Lightning in the dusk storm: a flash, then thunder a beat later.
  if (race.weather.storm) {
    race.nextThunder -= dt;
    if (race.nextThunder <= 0) {
      race.nextThunder = 7 + race.rng() * 8;
      race.flash = 1;
      race.events.push('thunder');
    }
  }
  if (race.flash > 0) race.flash = Math.max(0, race.flash - dt * 2.2);
  // Particle lifetimes: smoke fades fast, skid marks linger, sparks die
  // in a blink, and the camera shake settles back to still.
  for (const s of race.smoke) s.life -= dt * 1.4;
  race.smoke = race.smoke.filter((s) => s.life > 0);
  for (const m of race.skidMarks) m.life -= dt * 0.14;
  race.skidMarks = race.skidMarks.filter((m) => m.life > 0);
  for (const s of race.sparks) s.life -= dt * 2.6;
  race.sparks = race.sparks.filter((s) => s.life > 0);
  if (race.shake > 0) race.shake = Math.max(0, race.shake - dt * 2.4);

  // Feats unlock live (finish-time feats are checked again in finishRace).
  const fresh = checkFeats(race);
  for (const f of fresh) race.events.push('feat:' + f.id);
}
