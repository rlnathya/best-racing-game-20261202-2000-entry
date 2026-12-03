// MONSOON GP — rng: a small seeded random generator (mulberry32).
// Pure logic: the Node harness and the browser game both use it, so a race
// with the same seed and the same inputs always plays out the same way.
// SPDX-License-Identifier: MIT

/** A seeded PRNG: returns a function that yields numbers in [0, 1). */
export function createRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A float in [min, max) from the rng. */
export function rngRange(rng, min, max) {
  return min + rng() * (max - min);
}

/** An integer in [min, max] from the rng. */
export function rngInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

/** One element of `arr`, picked by the rng. */
export function rngPick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}
