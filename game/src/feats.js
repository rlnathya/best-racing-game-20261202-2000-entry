// MONSOON GP — feats: 23 achievements, checked every step of a race.
// A feat fires once, the first time its condition is true; the race keeps
// the list so the results screen and the HUD toasts can show them.
// Pure logic: no DOM, no canvas.
// SPDX-License-Identifier: MIT

/** All 23 feats: id, name, and what unlocks it. */
export const FEATS = [
  { id: 'first-blood', name: 'First Blood', desc: 'Salip rival pertama.' },
  { id: 'brake-master', name: 'Brake Master', desc: 'Rem sempurna sebelum tikungan (perfect brake).' },
  { id: 'drift-king', name: 'Drift King', desc: 'Total drift 10 detik.' },
  { id: 'slipstream', name: 'Slipstream', desc: 'Draft di belakang rival 5 detik.' },
  { id: 'clean-lap', name: 'Clean Lap', desc: 'Satu lap tanpa tabrakan.' },
  { id: 'rain-master', name: 'Rain Master', desc: 'Pimpin di akhir lap hujan (lap 2).' },
  { id: 'photo-finish', name: 'Photo Finish', desc: 'Menang dengan selisih di bawah 0,5 detik.' },
  { id: 'last-to-first', name: 'Last to First', desc: 'Start P8, finis P1.' },
  { id: 'boost-addict', name: 'Boost Addict', desc: 'Pakai boost 10 kali dalam satu balapan.' },
  { id: 'pad-surfer', name: 'Pad Surfer', desc: 'Lewati 5 boost pad.' },
  { id: 'mud-bath', name: 'Mud Bath', desc: 'Keluar jalur total 5 detik.' },
  { id: 'hairpin-hero', name: 'Hairpin Hero', desc: 'Drift melewati Volcano Hairpin.' },
  { id: 'hat-trick', name: 'Hat Trick', desc: '3 overtake dalam satu lap.' },
  { id: 'untouchable', name: 'Untouchable', desc: 'Finis balapan tanpa satu tabrakan pun.' },
  { id: 'speed-demon', name: 'Speed Demon', desc: 'Sentuh 300 km/h.' },
  { id: 'comeback-kid', name: 'Comeback Kid', desc: 'Sempat P8 lalu finis 3 besar.' },
  { id: 'perfect-start', name: 'Perfect Start', desc: 'Raih P5 atau lebih baik di akhir lap 1.' },
  { id: 'storm-rider', name: 'Storm Rider', desc: 'Pimpin di akhir lap 3 (badai senja).' },
  { id: 'podium', name: 'Podium', desc: 'Finis 3 besar di Grand Prix.' },
  { id: 'champion', name: 'Champion', desc: 'Menang Grand Prix.' },
  { id: 'time-trialist', name: 'Time Trialist', desc: 'Satu lap di bawah 32 detik di Time Trial.' },
  { id: 'duelist', name: 'Duelist', desc: '3 overtake boost dari duel dalam satu balapan.' },
  { id: 'shortcut-scout', name: 'Shortcut Scout', desc: 'Potong Volcano Hairpin lewat jalur tanah.' },
];

function lapOf(race, car) {
  return car.lap;
}

/** Conditions, read from the race state. Each returns true when earned. */
const CHECKS = {
  'first-blood': (r) => r.stats.overtakes >= 1,
  'brake-master': (r) => r.stats.perfectBrakes >= 1,
  'drift-king': (r) => r.stats.driftTime >= 10,
  'slipstream': (r) => r.stats.slipTime >= 5,
  'clean-lap': (r) => r.stats.cleanLaps >= 1,
  'rain-master': (r) => r.stats.ledEndOfLap2 === true,
  'photo-finish': (r) => r.phase === 'finished' && r.results && r.results.position === 1 && r.results.margin != null && r.results.margin < 0.5,
  'last-to-first': (r) => r.phase === 'finished' && r.results && r.results.position === 1,
  'boost-addict': (r) => r.stats.boostUses >= 10,
  'pad-surfer': (r) => r.stats.padsHit >= 5,
  'mud-bath': (r) => r.stats.offRoadTime >= 5,
  'hairpin-hero': (r) => r.stats.hairpinDrift === true,
  'hat-trick': (r) => r.stats.maxOvertakesInLap >= 3,
  'untouchable': (r) => r.phase === 'finished' && r.stats.collisions === 0,
  'speed-demon': (r) => r.stats.topKmh >= 300,
  'comeback-kid': (r) => r.phase === 'finished' && r.stats.wasLast === true && r.results && r.results.position <= 3,
  'perfect-start': (r) => r.stats.endOfLap1Position != null && r.stats.endOfLap1Position <= 5,
  'storm-rider': (r) => r.stats.ledEndOfLap3 === true,
  'podium': (r) => r.phase === 'finished' && r.results && r.results.position <= 3,
  'champion': (r) => r.phase === 'finished' && r.results && r.results.position === 1,
  'time-trialist': (r) => r.mode === 'tt' && r.player.bestLap != null && r.player.bestLap < 32,
  'duelist': (r) => r.stats.overtakeBoosts >= 3,
  'shortcut-scout': (r) => r.stats.shortcuts >= 1,
};

/**
 * Check every feat against the race; unlock the newly earned ones and
 * return their definitions (so the caller can toast them).
 */
export function checkFeats(race) {
  const fresh = [];
  for (const feat of FEATS) {
    if (race.featsUnlocked.includes(feat.id)) continue;
    const check = CHECKS[feat.id];
    if (check && check(race)) {
      race.featsUnlocked.push(feat.id);
      fresh.push(feat);
    }
  }
  return fresh;
}
