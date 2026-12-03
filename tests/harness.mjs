// MONSOON GP — headless harness: unit tests + logic simulation + skilled bot.
// Run: node tests/harness.mjs [bot-runs]
// Exit 0 only when every check passes.
// SPDX-License-Identifier: MIT
import { createRng, rngRange } from '../game/src/rng.js';
import { buildTrack, segmentAt, sectorAt, trackLength, SEG_LEN, BOOST_ZONES, BRAKE_ZONES, brakeZoneAt } from '../game/src/track.js';
import { CARS, CAR_LIST, createPlayer, updatePlayer, kmh } from '../game/src/player.js';
import { RIVALS, createRivals, updateRivals } from '../game/src/rivals.js';
import { SHORTCUT, shortcutZoneAt } from '../game/src/track.js';
import { FEATS, checkFeats } from '../game/src/feats.js';
import { createRace, stepRace, weatherForLap, TOTAL_LAPS, recomputePositions } from '../game/src/race.js';

let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log(`PASS ${name}`); }
  else { failed++; console.log(`FAIL ${name}${extra ? ' — ' + extra : ''}`); }
}
const DT = 1 / 60;
const IDLE = { up: false, down: false, left: false, right: false, drift: false, boost: false };
const GAS = { ...IDLE, up: true };

// ---------- unit: rng ----------
{
  const a = createRng(7), b = createRng(7);
  let same = true;
  for (let i = 0; i < 50; i++) if (a() !== b()) same = false;
  check('seeded rng deterministic', same);
  check('different seed differs', createRng(8)() !== createRng(7)());
  check('rngRange stays in range', rngRange(createRng(3), 5, 9) >= 5 && rngRange(createRng(3), 5, 9) < 9);
}

// ---------- unit: track ----------
{
  const t = buildTrack(1);
  check('track has 820 segments', t.segments.length === 820, `got ${t.segments.length}`);
  check('track length is 820 * SEG_LEN', trackLength(t) === 820 * SEG_LEN, `got ${trackLength(t)}`);
  check('segmentAt wraps around the loop', segmentAt(t, trackLength(t) + 100).index === segmentAt(t, 100).index);
  const pads = t.segments.filter((s) => s.boostPad).length;
  check('two boost-pad zones exist', pads === (BOOST_ZONES[0][1] - BOOST_ZONES[0][0] + 1) + (BOOST_ZONES[1][1] - BOOST_ZONES[1][0] + 1), `got ${pads}`);
  check('3 named sectors', t.sectors.length === 3 && t.sectors[1].name === 'VOLCANO HAIRPIN');
  check('sectorAt names the hairpin', sectorAt(t, 340 * SEG_LEN) === 'VOLCANO HAIRPIN', sectorAt(t, 340 * SEG_LEN));
  check('gantry sprite on segment 0', t.segments[0].sprites.some((s) => s.kind === 'gantry'));
  check('lighthouse sprite exists', t.segments.some((s) => s.sprites.some((sp) => sp.kind === 'lighthouse')));
  // The loop closes: the last segment's far end returns to the start
  // line's position and heading, or the road jumps sideways every lap.
  const last = t.segments[t.segments.length - 1];
  check('track closes laterally (last x2 ~ 0)', Math.abs(last.x2) < 1, `x2 ${last.x2}`);
  // Final heading = the last segment's step plus its own curve.
  check('track closes in heading (final dx ~ 0)', Math.abs((last.x2 - last.x1) + last.curve) < 0.01, `dx ${(last.x2 - last.x1) + last.curve}`);
  const zones = BRAKE_ZONES;
  check('3 brake zones defined', zones.length === 3, `got ${zones.length}`);
  const flagged = t.segments.filter((s) => s.brakeZone).length;
  check('brake-zone segments are flagged', flagged === zones.reduce((a, [f, to]) => a + (to - f + 1), 0), `got ${flagged}`);
  check('brakeZoneAt finds the hairpin zone', brakeZoneAt(300) === 0 && brakeZoneAt(100) === null, `300 -> ${brakeZoneAt(300)}`);
  // Every brake zone ends one segment before a real corner (|curve| >= 3).
  const cornerEntry = zones.every(([f, to]) => Math.abs(t.segments[to + 1].curve) >= 3);
  check('each brake zone leads into a real corner', cornerEntry);
  const t2 = buildTrack(1);
  check('same seed builds the same track', JSON.stringify(t.segments.map((s) => s.sprites)) === JSON.stringify(t2.segments.map((s) => s.sprites)));
}

// ---------- unit: cars / rivals / feats ----------
{
  check('4 player cars', CAR_LIST.length === 4, `got ${CAR_LIST.length}`);
  check('cars have distinct top speeds', new Set(CAR_LIST.map((c) => c.topSpeed)).size === 4);
  check('comet is fastest, turtle grippiest', CARS.comet.topSpeed > CARS.turtle.topSpeed && CARS.turtle.grip > CARS.comet.grip);
  check('7 rivals', RIVALS.length === 7);
  check('rivals have distinct skills', new Set(RIVALS.map((r) => r.skill)).size === 7);
  check('rivals have distinct silhouettes', new Set(RIVALS.map((r) => r.shape)).size === 7, RIVALS.map((r) => r.shape).join(','));
  check('player cars have distinct silhouettes', new Set(CAR_LIST.map((c) => c.shape)).size === 4, CAR_LIST.map((c) => c.shape).join(','));
  check('23 feats defined', FEATS.length === 23, `got ${FEATS.length}`);
  check('weather: lap 1 sunny grip 1.0', weatherForLap(1).grip === 1.0 && weatherForLap(1).name === 'SUNNY');
  check('weather: lap 2 rain grip 0.85', weatherForLap(2).grip === 0.85 && weatherForLap(2).rain === true);
  check('weather: lap 3 storm grip 0.78', weatherForLap(3).grip === 0.78 && weatherForLap(3).storm === true);
}

// ---------- unit: player physics ----------
function raceWithSpeed(speed, x, z) {
  const race = createRace(5, 'gp', 'storm');
  race.phase = 'racing';
  race.player.speed = speed;
  race.player.x = x;
  race.player.z = z;
  return race;
}
{
  const race = raceWithSpeed(0, 0, 0);
  updatePlayer(race, GAS, DT);
  check('gas accelerates', race.player.speed > 0, `speed ${race.player.speed}`);
  const fast = raceWithSpeed(6000, 0, 0);
  updatePlayer(fast, { ...IDLE, down: true }, DT);
  check('brake slows the car', fast.player.speed < 6000, `speed ${fast.player.speed}`);
  const coast = raceWithSpeed(6000, 0, 0);
  updatePlayer(coast, IDLE, DT);
  check('coast decays slowly', coast.player.speed > 5500 && coast.player.speed < 6000, `speed ${coast.player.speed}`);
}
{
  // Off-road costs real speed versus the same coast on asphalt.
  const on = raceWithSpeed(6000, 0, 0);
  const off = raceWithSpeed(6000, 1.6, 0);
  for (let i = 0; i < 60; i++) { updatePlayer(on, IDLE, DT); updatePlayer(off, IDLE, DT); }
  check('off-road is slower than asphalt', off.player.speed < on.player.speed - 500, `off ${off.player.speed} vs on ${on.player.speed}`);
  check('off-road time is counted', off.stats.offRoadTime > 0.9, `offRoadTime ${off.stats.offRoadTime}`);
}
{
  // Drift charges the boost meter while turning at speed. The driver
  // steers back toward the centre line so the car stays on the road
  // while the drift is held (holding one direction forever runs wide).
  const race = raceWithSpeed(5000, 0, 100 * SEG_LEN);
  const before = race.player.boost;
  for (let i = 0; i < 120; i++) {
    const steerLeft = race.player.x > 0.05;
    updatePlayer(race, { ...GAS, left: steerLeft, right: !steerLeft, drift: true }, DT);
  }
  check('drift charges boost', race.player.boost > before + 10, `boost ${before} -> ${race.player.boost}`);
  check('drift time is counted', race.stats.driftTime > 1.5, `driftTime ${race.stats.driftTime}`);
  check('drifting flag is set while drifting', race.player.drifting === true);
  // Releasing a charged drift fires the mini-boost.
  updatePlayer(race, GAS, DT);
  check('drift release fires a mini-boost', race.player.boosting > 0, `boosting ${race.player.boosting}`);
}
{
  // A boost pad fills the meter and counts as a pad hit.
  const race = raceWithSpeed(5000, 0, BOOST_ZONES[0][0] * SEG_LEN + 10);
  const before = race.player.boost;
  updatePlayer(race, GAS, DT);
  check('boost pad adds charge and counts', race.stats.padsHit === 1 && race.player.boost > before, `pads ${race.stats.padsHit} boost ${race.player.boost}`);
}
{
  // A shunt costs both cars speed and counts one collision.
  const race = raceWithSpeed(6000, 0, 5000);
  const rival = race.rivals[0];
  rival.z = 5100; rival.x = 0; rival.speed = 5500;
  const before = race.player.speed;
  updatePlayer(race, GAS, DT);
  check('collision counts once per shunt', race.stats.collisions === 1, `collisions ${race.stats.collisions}`);
  check('collision slows the player', race.player.speed < before, `speed ${before} -> ${race.player.speed}`);
}
{
  // Slipstream behind a rival pulls the player along.
  const race = raceWithSpeed(5000, 0, 5000);
  const rival = race.rivals[0];
  rival.z = 5000 + 1500; rival.x = 0.05; rival.speed = 5200;
  updatePlayer(race, GAS, DT);
  check('slipstream engages behind a rival', race.player.slipstreaming === true);
  check('slipstream time is counted', race.stats.slipTime > 0);
}
{
  // BRAKE! cue lights while approaching a corner too fast.
  const race = raceWithSpeed(7000, 0, 300 * SEG_LEN);
  updatePlayer(race, GAS, DT);
  check('brake cue shows in a brake zone at speed', race.brakeCue === true, `brakeCue ${race.brakeCue}`);
  const slow = raceWithSpeed(4000, 0, 300 * SEG_LEN);
  updatePlayer(slow, GAS, DT);
  check('brake cue stays off when slow enough', slow.brakeCue === false, `brakeCue ${slow.brakeCue}`);
}
{
  // Perfect brake: brake inside the zone, drop under the threshold
  // before the corner entry, and the meter fills + an event fires.
  const race = raceWithSpeed(7000, 0, 300 * SEG_LEN);
  const before = race.player.boost;
  let fired = false;
  for (let i = 0; i < 60 * 3; i++) {
    updatePlayer(race, { ...IDLE, down: true }, DT);
    if (race.events.includes('perfect-brake')) { fired = true; break; }
    if (segmentAt(race.track, race.player.z).index > 319) break;
  }
  check('perfect brake fires in the zone', fired, `events ${race.events.join(',')}`);
  check('perfect brake fills the boost meter', race.player.boost >= before + 10, `boost ${before} -> ${race.player.boost}`);
  check('perfect brake counts in stats', race.stats.perfectBrakes === 1, `perfectBrakes ${race.stats.perfectBrakes}`);
  const fresh = checkFeats(race);
  check('brake-master feat unlocks', fresh.some((f) => f.id === 'brake-master'), fresh.map((f) => f.id).join(','));
}
{
  // Overtake: passing a rival gains a position, fires the event and
  // records the from -> to for the toast.
  const race = createRace(5, 'gp', 'storm');
  race.phase = 'racing';
  race.player.speed = 6000;
  race.player.z = 6000; // ahead of the whole grid's tail
  stepRace(race, IDLE, DT);
  check('overtake event fires on a position gain', race.events.includes('overtake'), `events ${race.events.join(',')}`);
  check('overtake records from -> to', race.lastOvertake && race.lastOvertake.to < race.lastOvertake.from, JSON.stringify(race.lastOvertake));
  check('overtake counts in stats', race.stats.overtakes >= 1, `overtakes ${race.stats.overtakes}`);
}
{
  // Near miss: flashing past a rival's flank at close range pays boost.
  const race = raceWithSpeed(6000, 0, 5000);
  const rival = race.rivals[0];
  rival.z = 5300; rival.x = 0.45; rival.speed = 5000;
  const before = race.player.boost;
  updatePlayer(race, GAS, DT);
  check('near miss fires without a collision', race.events.includes('near-miss') && race.stats.collisions === 0, `events ${race.events.join(',')} collisions ${race.stats.collisions}`);
  check('near miss adds boost', race.player.boost > before, `boost ${before} -> ${race.player.boost}`);
  check('near miss counts in stats', race.stats.nearMisses === 1, `nearMisses ${race.stats.nearMisses}`);
}
{
  // Slipstream trickles boost, not just speed.
  const race = raceWithSpeed(5000, 0, 5000);
  const rival = race.rivals[0];
  rival.z = 5000 + 1500; rival.x = 0.05; rival.speed = 5200;
  const before = race.player.boost;
  for (let i = 0; i < 60; i++) {
    rival.z += 5200 * DT; // the rival keeps its pace, as in a real race
    updatePlayer(race, GAS, DT);
  }
  check('slipstream trickles boost over time', race.player.boost > before + 5, `boost ${before} -> ${race.player.boost}`);
}
{
  // Drift spawns smoke puffs + skid marks, and a shunt spawns sparks
  // and a camera shake.
  const race = raceWithSpeed(5000, 0, 100 * SEG_LEN);
  for (let i = 0; i < 60; i++) {
    const steerLeft = race.player.x > 0.05;
    updatePlayer(race, { ...GAS, left: steerLeft, right: !steerLeft, drift: true }, DT);
  }
  check('drift spawns tyre smoke', race.smoke.length > 0, `smoke ${race.smoke.length}`);
  check('drift lays skid marks', race.skidMarks.length > 0, `skidMarks ${race.skidMarks.length}`);
  const bump = raceWithSpeed(6000, 0, 5000);
  const rival = bump.rivals[0];
  rival.z = 5100; rival.x = 0; rival.speed = 5500;
  updatePlayer(bump, GAS, DT);
  check('collision spawns sparks', bump.sparks.length > 0, `sparks ${bump.sparks.length}`);
  check('collision jolts the camera', bump.shake > 0, `shake ${bump.shake}`);
}
{
  // Speed readout: top speed of STORM is 336 km/h.
  check('kmh readout: 8400 u/s = 336 km/h', kmh(8400) === 336, `got ${kmh(8400)}`);
}

{
  // Rubber band v3: the same rival, same spot, but the player 30k ahead
  // instead of 5k — the far-behind rival must accelerate clearly harder.
  function rivalSpeedAfter(playerZ, rivalZ, steps) {
    const race = createRace(5, 'gp', 'storm');
    race.phase = 'racing';
    race.player.z = playerZ;
    race.player.lap = 1;
    const r = race.rivals[0];
    r.z = rivalZ; r.speed = 5000; r.lap = 1;
    for (let i = 0; i < steps; i++) updateRivals(race, DT);
    return r.speed;
  }
  const near = rivalSpeedAfter(100 * SEG_LEN + 5000, 100 * SEG_LEN, 30);
  const far = rivalSpeedAfter(100 * SEG_LEN + 35000, 100 * SEG_LEN, 30);
  check('rubber band: rival far behind accelerates harder', far > near + 100, `near ${near.toFixed(0)} far ${far.toFixed(0)}`);
  // And a rival far ahead of the player eases off versus one just ahead.
  // (Rival on the flat Palm Straight, seg 400, so the corner factor is 1
  // in both cases and only the band differs.)
  const justAhead = rivalSpeedAfter(400 * SEG_LEN - 4000, 400 * SEG_LEN, 30);
  const farAhead = rivalSpeedAfter(400 * SEG_LEN - 34000, 400 * SEG_LEN, 30);
  check('rubber band: rival far ahead eases off', farAhead < justAhead - 50, `justAhead ${justAhead.toFixed(0)} farAhead ${farAhead.toFixed(0)}`);
}
{
  // Duel: a rival 0.25 s ahead on the player's line lights the duel,
  // counts duel time, and charges the slipstream twice as fast.
  const race = raceWithSpeed(6000, 0, 5000);
  const rival = race.rivals[0];
  rival.z = 5000 + 1500; rival.x = 0.05; rival.speed = 5500;
  updatePlayer(race, GAS, DT);
  check('duel engages within 0.7s of a rival', race.player.dueling === true && race.player.duelGap != null && race.player.duelGap < 0.7, `dueling ${race.player.dueling} gap ${race.player.duelGap}`);
  check('duel time is counted', race.stats.duelTime > 0, `duelTime ${race.stats.duelTime}`);
  const before = race.player.boost;
  for (let i = 0; i < 60; i++) {
    rival.z += 5500 * DT; // the rival keeps its pace, as in a real race
    updatePlayer(race, GAS, DT);
  }
  check('duel slipstream charges boost twice as fast', race.player.boost > before + 15, `boost ${before} -> ${race.player.boost}`);
}
{
  // Overtake boost: a duel pass (rival just ahead, offset so there is no
  // shunt) fires 'duel-boost', leaves the player boosting, and counts.
  const race = createRace(5, 'gp', 'storm');
  race.phase = 'racing';
  race.player.speed = 6000;
  race.player.z = 6000;
  race.stats.overtakeBoosts = 2; // one more duel pass earns Duelist
  const rival = race.rivals[0];
  rival.z = 7000; rival.x = 0.5; rival.speed = 3000; rival.lap = 1;
  let fired = false;
  for (let i = 0; i < 120; i++) {
    stepRace(race, GAS, DT);
    if (race.events.includes('duel-boost')) { fired = true; break; }
  }
  check('duel pass fires overtake boost', fired && race.stats.overtakeBoosts === 3, `events ${race.events.join(',')} boosts ${race.stats.overtakeBoosts}`);
  check('overtake boost leaves the player boosting', race.player.boosting > 0, `boosting ${race.player.boosting}`);
  check('duelist feat unlocks', race.featsUnlocked.includes('duelist'), race.featsUnlocked.join(','));
}
{
  // Shortcut: steer wide right at the hairpin entry and the dirt lane
  // jumps the car from segment 330 to segment 378.
  check('shortcut zone is the hairpin dirt', shortcutZoneAt(320) === true && shortcutZoneAt(100) === false, `320 -> ${shortcutZoneAt(320)}`);
  check('shortcut constants are sane', SHORTCUT.entrySeg < SHORTCUT.armSeg && SHORTCUT.armSeg < SHORTCUT.exitSeg, JSON.stringify(SHORTCUT));
  const race = raceWithSpeed(6000, 0.95, 320 * SEG_LEN);
  let jumped = false;
  for (let i = 0; i < 60 * 6; i++) {
    updatePlayer(race, { ...GAS, right: true }, DT);
    if (race.events.includes('shortcut')) { jumped = true; break; }
    if (race.player.z >= 378 * SEG_LEN) break;
  }
  check('shortcut cut jumps the hairpin', jumped && race.player.z >= 378 * SEG_LEN, `z ${Math.round(race.player.z)} events ${race.events.join(',')}`);
  check('shortcut counts in stats', race.stats.shortcuts === 1, `shortcuts ${race.stats.shortcuts}`);
  check('shortcut-scout feat unlocks', checkFeats(race).some((f) => f.id === 'shortcut-scout'), race.featsUnlocked.join(','));
  // Bailing off the dirt before segment 330 cancels the cut.
  const bail = raceWithSpeed(6000, 0.95, 320 * SEG_LEN);
  for (let i = 0; i < 60; i++) updatePlayer(bail, { ...GAS, left: true }, DT);
  check('bailing off the dirt cancels the shortcut', bail.player.onShortcut === false && bail.stats.shortcuts === 0, `onShortcut ${bail.player.onShortcut} shortcuts ${bail.stats.shortcuts}`);
  // The dirt is slow: riding it caps the speed well under top speed.
  const dirt = raceWithSpeed(7000, 0.95, 320 * SEG_LEN);
  for (let i = 0; i < 30; i++) updatePlayer(dirt, { ...GAS, right: true }, DT);
  check('shortcut dirt caps speed', dirt.player.speed < dirt.player.car.topSpeed * 0.6, `speed ${Math.round(dirt.player.speed)}`);
}
{
  // Live GAP: seconds to the car ahead and the car behind.
  const race = createRace(5, 'gp', 'storm');
  race.phase = 'racing';
  race.player.speed = 6000;
  race.player.z = 6000;
  const rival = race.rivals[0];
  rival.z = 6000 + 4800; rival.x = 0; rival.speed = 6000; rival.lap = 1;
  stepRace(race, IDLE, DT);
  check('gap ahead is ~0.8s for a rival 4800u ahead', race.gapAheadSec != null && Math.abs(race.gapAheadSec - 0.8) < 0.2, `gapAhead ${race.gapAheadSec}`);
  check('gap behind is positive with a rival behind', race.gapBehindSec != null && race.gapBehindSec > 0, `gapBehind ${race.gapBehindSec}`);
}
{
  // Sector splits: crossing from S1 into S2 banks the S1 time.
  const race = createRace(5, 'gp', 'storm');
  race.phase = 'racing';
  race.player.z = 319 * SEG_LEN;
  race.player.speed = 6000;
  race.sectorStart = 10;
  race.time = 22;
  let split = null;
  for (let i = 0; i < 120; i++) {
    stepRace(race, GAS, DT);
    if (race.sectorSplits.length > 0) { split = race.sectorSplits[0]; break; }
  }
  check('sector split banks S1 time', split && split.sector === 'PALM STRAIGHT' && split.time > 10, JSON.stringify(split));
  check('first sector split has no delta yet', split && split.delta === null, JSON.stringify(split));
}

// ---------- unit: feats ----------
{
  const race = createRace(9, 'gp', 'storm');
  race.stats.driftTime = 10.5;
  race.stats.slipTime = 5.2;
  const fresh = checkFeats(race);
  check('drift king + slipstream unlock', fresh.some((f) => f.id === 'drift-king') && fresh.some((f) => f.id === 'slipstream'), fresh.map((f) => f.id).join(','));
  const again = checkFeats(race);
  check('feats unlock only once', again.length === 0);
}

// ---------- sim: full race with a scripted driver ----------
function curveAhead(track, z, n) {
  let sum = 0;
  for (let i = 0; i < n; i++) sum += segmentAt(track, z + i * SEG_LEN).curve;
  return sum / n;
}

/** The skilled bot: brakes before corners, drifts them, boosts straights. */
export function botInput(race) {
  const p = race.player;
  const ahead = curveAhead(race.track, p.z, 14);
  let maxAbs = 0;
  for (let i = 0; i < 12; i++) maxAbs = Math.max(maxAbs, Math.abs(segmentAt(race.track, p.z + i * SEG_LEN).curve));
  // Brake for the sharpest bend ahead, not just the average: on the Esses
  // the average cancels out while each bend is still sharp.
  const effCurve = Math.max(Math.abs(ahead) * 1.15, maxAbs * 0.8);
  const target = p.car.topSpeed * (1 - Math.min(0.52, effCurve * 0.095));
  // Overtake: a rival sitting on the racing line ahead means going around
  // it on the other side instead of shunting its bumper all race.
  let wantX = Math.max(-0.65, Math.min(0.65, ahead * 0.16));
  for (const r of race.rivals) {
    if (r.finished) continue;
    const dz = (r.z - p.z + race.track.length) % race.track.length;
    if (dz > 150 && dz < 6000 && Math.abs(r.x - p.x) < 0.8) {
      wantX = r.x > 0 ? -0.78 : 0.78;
      break;
    }
  }
  const steer = wantX - p.x;
  const left = steer < -0.06;
  const right = steer > 0.06;
  const rivalAhead = race.rivals.some((r) => {
    if (r.finished) return false;
    const dz = (r.z - p.z + race.track.length) % race.track.length;
    return dz > 150 && dz < 3000;
  });
  return {
    up: p.speed < target,
    down: p.speed > target * 1.12,
    left,
    right,
    drift: Math.abs(ahead) > 1.2 && p.speed > p.car.topSpeed * 0.45 && (left || right),
    boost: (Math.abs(ahead) < 0.4 && p.boost > 55) || (rivalAhead && p.boost > 30),
  };
}

function botRun(seed, carId = 'comet', maxSteps = 60 * 300) {
  const race = createRace(seed, 'gp', carId);
  let steps = 0;
  while (race.phase !== 'finished' && steps < maxSteps) {
    stepRace(race, race.phase === 'racing' ? botInput(race) : IDLE, DT);
    steps++;
  }
  return { race, steps };
}

{
  const { race } = botRun(42);
  check('bot finishes 3 laps', race.phase === 'finished', `phase ${race.phase} lap ${race.player.lap}`);
  check('3 lap times recorded', race.player.lapTimes.length === 3, `got ${race.player.lapTimes.length}`);
  check('best lap is the fastest lap', race.player.bestLap === Math.min(...race.player.lapTimes));
  check('results have a position 1..8', race.results && race.results.position >= 1 && race.results.position <= 8, `pos ${race.results?.position}`);
  check('results order has 8 cars', race.results && race.results.order.length === 8);
  check('race time is plausible (60-240s)', race.time > 60 && race.time < 240, `time ${race.time.toFixed(1)}s`);
  check('weather changed to storm by lap 3', race.weather.name === 'DUSK STORM');
}

{
  // Determinism: same seed + same inputs = identical outcome.
  function scripted(seed) {
    const race = createRace(seed, 'gp', 'falcon');
    for (let i = 0; i < 60 * 40; i++) {
      const input = { up: true, down: i % 600 > 500, left: Math.sin(i / 90) > 0.4, right: Math.sin(i / 90) < -0.4, drift: i % 240 < 40, boost: i % 300 === 0 };
      stepRace(race, race.phase === 'racing' ? input : IDLE, DT);
      if (race.phase === 'finished') break;
    }
    return JSON.stringify({ phase: race.phase, lap: race.player.lap, z: Math.round(race.player.z), speed: Math.round(race.player.speed), pos: race.player.position, time: race.time.toFixed(3), stats: race.stats });
  }
  const a = scripted(77), b = scripted(77);
  check('deterministic sim: 2 runs identical', a === b);
}

{
  // Time trial: no rivals, same lap logic.
  const race = createRace(11, 'tt', 'comet');
  check('time trial has no rivals', race.rivals.length === 0);
  let steps = 0;
  while (race.phase !== 'finished' && steps < 60 * 300) {
    stepRace(race, race.phase === 'racing' ? botInput(race) : IDLE, DT);
    steps++;
  }
  check('time trial finishes 3 laps', race.phase === 'finished', `phase ${race.phase}`);
  check('time trial position is P1/1', race.results && race.results.position === 1 && race.results.total === 1);
}

// ---------- skilled bot: 24 runs ----------
const botRuns = Number(process.argv[2] ?? '24');
let finishes = 0;
let wins = 0;
const spreads = [];   // P1-P8 field spread at the player's finish, seconds
const tightRuns = []; // runs where a rival stayed < 0.45 s away on average
const posChangesAll = [];
for (let i = 0; i < botRuns; i++) {
  const race = createRace(1000 + i * 17, 'gp', 'comet');
  let steps = 0;
  let changes = 0, lastPos = 8;
  let nearSamples = [];
  while (race.phase !== 'finished' && steps < 60 * 300) {
    stepRace(race, race.phase === 'racing' ? botInput(race) : IDLE, DT);
    steps++;
    if (race.phase === 'racing' && race.player.position !== lastPos) { changes++; lastPos = race.player.position; }
    if (steps % 600 === 0 && race.phase === 'racing') {
      const pp = (race.player.lap - 1) * race.track.length + race.player.z;
      let nearest = Infinity;
      for (const c of [race.player, ...race.rivals]) {
        const v = (c.lap - 1) * race.track.length + c.z;
        if (v !== pp) nearest = Math.min(nearest, Math.abs(v - pp));
      }
      nearSamples.push(nearest);
    }
  }
  const done = race.phase === 'finished';
  if (done) {
    finishes++;
    if (race.results.position === 1) wins++;
    const progs = [race.player, ...race.rivals].map((c) => (c.lap - 1) * race.track.length + c.z);
    const spreadSec = (Math.max(...progs) - Math.min(...progs)) / 8000;
    spreads.push(spreadSec);
    const avgNear = nearSamples.length ? nearSamples.reduce((a, b) => a + b, 0) / nearSamples.length / 8000 : 99;
    if (avgNear < 0.45) tightRuns.push(i + 1);
    posChangesAll.push(changes);
    console.log(`BOT run ${i + 1}: ${race.phase} pos ${race.results?.position ?? '-'} time ${race.time.toFixed(1)}s laps ${race.player.lapTimes.length} steps ${steps} spread ${spreadSec.toFixed(2)}s avgNearest ${avgNear.toFixed(2)}s posChanges ${changes}`);
  } else {
    console.log(`BOT run ${i + 1}: NOT FINISHED steps ${steps}`);
  }
}
const avgSpread = spreads.length ? spreads.reduce((a, b) => a + b, 0) / spreads.length : 99;
const avgPosChanges = posChangesAll.length ? posChangesAll.reduce((a, b) => a + b, 0) / posChangesAll.length : 0;
console.log(`BOT finish rate: ${finishes}/${botRuns} (target >= 60%)`);
console.log(`BOT win rate: ${wins}/${botRuns} (target >= 25%, band 50-75%)`);
console.log(`BOT field spread at finish: avg ${avgSpread.toFixed(2)}s (v2 baseline 8.45s)`);
console.log(`BOT tight runs (rival < 0.45s away on avg): ${tightRuns.length}/${botRuns} (v2 baseline 13/24)`);
console.log(`BOT position changes per run: avg ${avgPosChanges.toFixed(1)} (v2 baseline 65.3)`);
check('bot finishes 3 laps in >=60% of runs', finishes / botRuns >= 0.6, `${finishes}/${botRuns}`);
check('bot wins (P1) in >=25% of runs', wins / botRuns >= 0.25, `${wins}/${botRuns}`);
check('bot field stays closer than v2 (avg spread < 8.45s)', avgSpread < 8.45, `avg ${avgSpread.toFixed(2)}s`);

console.log(`\nHARNESS: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
