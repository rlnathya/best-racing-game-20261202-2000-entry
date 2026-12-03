// MONSOON GP — track: the Krakatau Coast Circuit, built from segments.
// A segment is one slice of road (SEG_LEN long) with a curve, a height and
// optional roadside sprites. The road is a closed loop: the last segment
// joins the first, and positions wrap around its total length.
// Pure logic: no DOM, no canvas — the harness tests this directly.
// SPDX-License-Identifier: MIT
import { createRng, rngRange } from './rng.js';

/** Length of one road segment, in world units. */
export const SEG_LEN = 200;
/** Half the road's width, in world units (lateral position runs -1..1). */
export const ROAD_HALF = 2200;
/** How far ahead the renderer draws, in segments. */
export const DRAW_DISTANCE = 170;

/**
 * The circuit plan: [segments, curve, height change per segment].
 * Curve bends the road sideways (positive = right); height lifts or drops it.
 * Three named sectors: Palm Straight, Volcano Hairpin, Lighthouse Esses.
 */
const PLAN = [
  [80, 0, 0],    // start/finish straight
  [60, 2, 0],    // gentle right
  [50, 0, 3],    // climb
  [70, -3, 1],   // left sweeper, still climbing
  [60, 0, -4],   // downhill straight
  [30, 5, 0],    // VOLCANO HAIRPIN, hard right
  [30, -4, 0],   // hairpin exit, hard left
  [100, 0, 0],   // Palm Straight (boost pads live here)
  [40, 3, 2],    // right kink up
  [50, -4, 0],   // Lighthouse Esses, left
  [50, 4, 0],    // Lighthouse Esses, right
  [80, -2, -1],  // long left downhill
  // Closing sweeper: the plan's curves must sum to a closed loop — the
  // road's lateral offset and heading have to return to zero at the line,
  // or the road visibly jumps sideways every lap. These two bends
  // (3.5 then -4.5) bring both back to exactly zero.
  [80, 3.5, 0],  // final sweeper right (boost pads live here)
  [40, -4.5, 0], // final kink left onto the start straight
];

/** Named sectors of the circuit, by segment range. */
export const SECTORS = [
  { name: 'PALM STRAIGHT', from: 0, to: 320 },
  { name: 'VOLCANO HAIRPIN', from: 320, to: 520 },
  { name: 'LIGHTHOUSE ESSES', from: 520, to: 820 },
];

/** Boost-pad zones: [first segment, last segment] (inclusive). */
export const BOOST_ZONES = [[428, 442], [742, 756]];

/**
 * Brake zones: [first segment, last segment] (inclusive) of chevron-marked
 * road just before each big corner. Corner entries: hairpin at 320,
 * Esses kink at 480, final sweeper at 700. A driver who brakes inside a
 * zone and drops below 62% of top speed before the corner entry earns a
 * PERFECT BRAKE (+boost). The zones are what makes criterion 2 visible:
 * the corner pays for braking early, on the road itself.
 */
export const BRAKE_ZONES = [[296, 319], [456, 479], [676, 699]];
/** Speed ratio a perfect brake must reach before the corner entry. */
export const PERFECT_BRAKE_RATIO = 0.62;
/** Corner entries the zones lead into: hairpin 320, Esses kink 480,
// final sweeper 700 — each zone ends one segment before its corner. */

/**
 * The Volcano Hairpin shortcut: a dirt lane on the right edge of the road
 * that cuts the hairpin. Enter it (segments 318-329, x > 0.85) and stay on
 * the dirt until segment 330, and the road jumps you to segment 378 —
 * about 48 segments (~1.2 s) skipped, at the price of slow dirt speed.
 * Bail off the dirt before segment 330 and the cut is lost.
 */
export const SHORTCUT = { entrySeg: 318, armSeg: 330, exitSeg: 378, entryX: 0.85, stayX: 0.7 };

/** True while segment `index` is inside the shortcut's dirt lane. */
export function shortcutZoneAt(index) {
  return index >= SHORTCUT.entrySeg && index < SHORTCUT.exitSeg;
}

/** The brake zone holding segment `index`, or null when not in one. */
export function brakeZoneAt(index) {
  for (let z = 0; z < BRAKE_ZONES.length; z++) {
    if (index >= BRAKE_ZONES[z][0] && index <= BRAKE_ZONES[z][1]) return z;
  }
  return null;
}

/**
 * Build the circuit. Returns { segments, length, sectors }.
 * Each segment: { index, curve, x1, y1, x2, y2, z, boostPad, brakeZone,
 * sector, sprites }.
 * (x, y) are the road centre's world coordinates; z is the segment start.
 * sprites: [{ kind: 'palm' | 'rock' | 'lighthouse' | 'gantry', offset }]
 * where offset is lateral, in road half-widths (1 = the road edge).
 */
export function buildTrack(seed) {
  const rng = createRng(seed);
  const segments = [];
  let x = 0;
  let y = 0;
  let dx = 0;
  let index = 0;

  for (const [count, curve, dy] of PLAN) {
    for (let i = 0; i < count; i++) {
      const x1 = x;
      const y1 = y;
      x += dx;
      dx += curve;
      y += dy;
      const seg = {
        index,
        curve,
        x1,
        y1,
        x2: x,
        y2: y,
        z: index * SEG_LEN,
        boostPad: false,
        brakeZone: false,
        sector: sectorIndex(index),
        sprites: [],
      };
      segments.push(seg);
      index++;
    }
  }

  for (const [from, to] of BOOST_ZONES) {
    for (let i = from; i <= to; i++) segments[i].boostPad = true;
  }

  // Brake zones: chevron-marked road before each big corner.
  for (const [from, to] of BRAKE_ZONES) {
    for (let i = from; i <= to; i++) segments[i].brakeZone = true;
  }

  // Roadside dressing, seeded so every build with the same seed matches.
  for (const seg of segments) {
    if (seg.index === 0) {
      seg.sprites.push({ kind: 'gantry', offset: 0 });
      continue;
    }
    if (Math.abs(seg.curve) < 0.5 && rng() < 0.22) {
      seg.sprites.push({ kind: 'palm', offset: rng() < 0.5 ? -rngRange(rng, 1.5, 3.4) : rngRange(rng, 1.5, 3.4) });
    } else if (rng() < 0.08) {
      seg.sprites.push({ kind: 'rock', offset: rng() < 0.5 ? -rngRange(rng, 1.4, 3.0) : rngRange(rng, 1.4, 3.0) });
    }
    if (seg.index === 592) seg.sprites.push({ kind: 'lighthouse', offset: -2.4 });
    if (seg.index === 596) seg.sprites.push({ kind: 'palm', offset: 2.1 });
    // The shortcut sign stands past the hairpin entry, on the dirt side —
    // far enough up the road (seg 336) that it renders at a readable
    // size: at seg 324 it filled a quarter of the frame and clipped.
    if (seg.index === 336) seg.sprites.push({ kind: 'shortcut-sign', offset: 1.35 });
  }

  return { segments, length: segments.length * SEG_LEN, sectors: SECTORS };
}

function sectorIndex(i) {
  for (let s = 0; s < SECTORS.length; s++) {
    if (i >= SECTORS[s].from && i < SECTORS[s].to) return s;
  }
  return SECTORS.length - 1;
}

/** Total length of the track, in world units. */
export function trackLength(track) {
  return track.length;
}

/** The segment holding distance `z` (wraps around the loop). */
export function segmentAt(track, z) {
  const n = track.segments.length;
  const wrapped = ((z % track.length) + track.length) % track.length;
  return track.segments[Math.floor(wrapped / SEG_LEN) % n];
}

/** The sector name at distance `z`. */
export function sectorAt(track, z) {
  const seg = segmentAt(track, z);
  return track.sectors[seg.sector].name;
}

/** The sector index (0..2) at distance `z`. */
export function sectorIndexAt(track, z) {
  return segmentAt(track, z).sector;
}

/** The road centre's world x at distance `z` (linear between segment ends). */
export function roadXAt(track, z) {
  const seg = segmentAt(track, z);
  const t = (((z % track.length) + track.length) % track.length) / SEG_LEN - seg.index;
  const frac = Math.max(0, Math.min(1, t));
  return seg.x1 + (seg.x2 - seg.x1) * frac;
}

/** The road centre's world y at distance `z`. */
export function roadYAt(track, z) {
  const seg = segmentAt(track, z);
  const t = (((z % track.length) + track.length) % track.length) / SEG_LEN - seg.index;
  const frac = Math.max(0, Math.min(1, t));
  return seg.y1 + (seg.y2 - seg.y1) * frac;
}
