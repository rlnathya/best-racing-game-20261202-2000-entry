// MONSOON GP — main: boot, game loop and screen state machine.
// Menu -> countdown -> racing -> paused / finished. Wires the race core,
// the renderer, the HUD, the audio and the input together, and exposes
// window.__mgpGame / __mgpAudio / __mgpSfx for the E2E probe.
// SPDX-License-Identifier: MIT
import { createRace, stepRace, TOTAL_LAPS } from './race.js';
import { renderRace } from './render.js';
import { createHud, updateHud, drawMinimap, showBanner, showToast, showCountdown, hideCountdown, showResults, fmtTime } from './hud.js';
import { createInput, attachInput, readInput, consumePressed, clearPressed } from './input.js';
import { createAudio, unlockAudio, setMuted, startEngine, setEngine, stopEngine, startRain, stopRain, sfxSkid, sfxBoost, sfxCountdown, sfxCheckpoint, sfxFinish, sfxThunder, sfxBrake, sfxOvertake, sfxDuel, sfxShortcut, SFX } from './audio.js';
import { CAR_LIST } from './player.js';
import { FEATS } from './feats.js';
import { stageShot, SHOT_NAMES } from './shots.js';

const params = new URLSearchParams(window.location.search);
const seedParam = Number(params.get('seed') || '20261203');
const shotName = params.get('shot');

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = 1280;
const H = 720;

const hud = createHud();
const input = createInput();
const audio = createAudio();
attachInput(input, () => unlockAudio(audio));

// --- screens: menu | countdown | racing | paused | finished | shot ---
let screen = 'menu';
let race = null;
let menuRace = null;
let mode = 'gp';
let carId = 'storm';
let camFar = false;
let camHigh = false;
let minimapOn = true;
let viewTime = 0;

const exposed = {
  get screen() { return screen; },
  get race() { return race; },
  get mode() { return mode; },
  get carId() { return carId; },
  get camFar() { return camFar; },
  get camHigh() { return camHigh; },
  get minimapOn() { return minimapOn; },
};
window.__mgpGame = exposed;
window.__mgpAudio = audio;
window.__mgpSfx = SFX;
window.__shotReady = false;

// --- menu wiring ---
const carCards = [...document.querySelectorAll('.car-card')];
function selectCar(id) {
  carId = id;
  carCards.forEach((el) => el.classList.toggle('selected', el.dataset.car === id));
}
carCards.forEach((el) => el.addEventListener('click', () => { selectCar(el.dataset.car); unlockAudio(audio); }));
const modeBtns = [...document.querySelectorAll('.mode-btn')];
function selectMode(m) {
  mode = m;
  modeBtns.forEach((el) => el.classList.toggle('selected', el.dataset.mode === m));
}
modeBtns.forEach((el) => el.addEventListener('click', () => { selectMode(el.dataset.mode); unlockAudio(audio); }));
document.getElementById('start-btn').addEventListener('click', () => startRace());
document.getElementById('help-btn').addEventListener('click', () => toggleHelp());
document.getElementById('resume-btn').addEventListener('click', () => resumeRace());
document.getElementById('quit-btn').addEventListener('click', () => backToMenu());
document.getElementById('again-btn').addEventListener('click', () => startRace());
document.getElementById('menu-btn').addEventListener('click', () => backToMenu());

function show(el, on) {
  if (el) el.classList.toggle('show', on);
}

function toggleHelp() {
  if (!hud.help) return;
  hud.help.classList.toggle('show');
}

function backToMenu() {
  stopEngine(audio);
  stopRain(audio);
  screen = 'menu';
  show(hud.menu, true);
  show(hud.results, false);
  show(hud.paused, false);
  hideCountdown(hud);
  document.getElementById('hud').classList.add('hidden');
  menuRace = stageShot('cover', seedParam);
  clearPressed(input);
}

function startRace() {
  unlockAudio(audio);
  stopEngine(audio);
  stopRain(audio);
  race = createRace(seedParam + Math.floor(Math.random() * 1000), mode, carId);
  screen = 'countdown';
  show(hud.menu, false);
  show(hud.results, false);
  show(hud.paused, false);
  show(hud.help, false);
  document.getElementById('hud').classList.remove('hidden');
  showBanner(hud, 'MONSOON GP', '3 lap — matahari, hujan, badai senja');
  clearPressed(input);
}

function resumeRace() {
  if (screen !== 'paused') return;
  screen = 'racing';
  show(hud.paused, false);
  clearPressed(input);
}

function pauseRace() {
  if (screen !== 'racing') return;
  screen = 'paused';
  show(hud.paused, true);
}

/** Drain the race's event list: sounds, banners, toasts, screen changes. */
function drainEvents() {
  if (!race) return;
  for (const ev of race.events.splice(0)) {
    if (ev === 'beep') sfxCountdown(audio, false);
    else if (ev === 'go') { sfxCountdown(audio, true); showBanner(hud, 'GO!'); }
    else if (ev === 'engine') startEngine(audio);
    else if (ev === 'skid') sfxSkid(audio);
    else if (ev === 'boost') sfxBoost(audio);
    else if (ev === 'pad') sfxBoost(audio);
    else if (ev === 'lap') sfxCheckpoint(audio);
    else if (ev === 'collision') { sfxSkid(audio); showToast(hud, '💥 BUMP!'); }
    else if (ev === 'overtake') {
      sfxOvertake(audio);
      const o = race.lastOvertake;
      showToast(hud, o ? `🏁 OVERTAKE! P${o.from} → P${o.to}` : '🏁 OVERTAKE!');
    }
    else if (ev === 'duel-boost') { sfxDuel(audio); showToast(hud, '⚡ OVERTAKE BOOST!'); }
    else if (ev === 'shortcut') { sfxShortcut(audio); showToast(hud, '✂️ SHORTCUT! Potong hairpin'); }
    else if (ev === 'shortcut-enter') { /* dirt rumble only: the cut pays on exit */ }
    else if (ev === 'near-miss') { sfxOvertake(audio); showToast(hud, '⚡ NEAR MISS +BOOST'); }
    else if (ev === 'perfect-brake') { sfxBrake(audio); showToast(hud, '🛑 PERFECT BRAKE +BOOST'); }
    else if (ev === 'weather-rain') { startRain(audio); showBanner(hud, 'LAP 2 — RAIN', 'Grip turun, jalan licin'); }
    else if (ev === 'weather-storm') { showBanner(hud, 'LAP 3 — DUSK STORM', 'Lampu menyala, grip terendah'); }
    else if (ev === 'final-lap') showBanner(hud, 'FINAL LAP', 'Satu putaran lagi!');
    else if (ev === 'thunder') sfxThunder(audio);
    else if (ev === 'finish') {
      sfxFinish(audio);
      stopEngine(audio);
      stopRain(audio);
      screen = 'finished';
      showResults(hud, race);
    } else if (ev.startsWith('feat:')) {
      const feat = FEATS.find((f) => f.id === ev.slice(5));
      if (feat) showToast(hud, `★ ${feat.name} — ${feat.desc}`);
    }
  }
}

/** Every key with a job, checked once per frame (edge presses). */
function handleKeys() {
  if (consumePressed(input, 'Enter')) {
    if (screen === 'menu') startRace();
    else if (screen === 'finished') startRace();
  }
  if (consumePressed(input, 'KeyR')) {
    if (screen === 'racing' || screen === 'paused' || screen === 'finished') startRace();
  }
  if (consumePressed(input, 'KeyP')) {
    if (screen === 'racing') pauseRace();
    else if (screen === 'paused') resumeRace();
  }
  if (consumePressed(input, 'KeyM')) {
    setMuted(audio, !audio.muted);
    showToast(hud, audio.muted ? 'Suara: MATI' : 'Suara: HIDUP');
  }
  if (consumePressed(input, 'Escape')) {
    if (screen === 'paused' || screen === 'finished') backToMenu();
    else if (screen === 'racing') pauseRace();
    else if (hud.help && hud.help.classList.contains('show')) toggleHelp();
  }
  if (consumePressed(input, 'KeyB')) {
    camFar = !camFar;
    showToast(hud, camFar ? 'Kamera: JAUH' : 'Kamera: DEKAT');
  }
  if (consumePressed(input, 'KeyE')) {
    camHigh = !camHigh;
    showToast(hud, camHigh ? 'Kamera: TINGGI' : 'Kamera: RENDAH');
  }
  if (consumePressed(input, 'KeyQ')) {
    minimapOn = !minimapOn;
    if (hud.minimapWrap) hud.minimapWrap.style.display = minimapOn ? 'block' : 'none';
    showToast(hud, minimapOn ? 'Minimap: HIDUP' : 'Minimap: MATI');
  }
  if (consumePressed(input, 'KeyH')) toggleHelp();
  // Menu shortcuts: 1-4 pick a car, G/T pick a mode.
  if (screen === 'menu') {
    for (let i = 0; i < CAR_LIST.length; i++) {
      if (consumePressed(input, 'Digit' + (i + 1))) selectCar(CAR_LIST[i].id);
    }
    if (consumePressed(input, 'KeyG')) selectMode('gp');
    if (consumePressed(input, 'KeyT')) selectMode('tt');
  }
}

// --- the loop: fixed 1/60 steps, render every frame ---
let last = performance.now();
let acc = 0;
let minimapTimer = 0;

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  viewTime += dt;

  handleKeys();

  if (screen === 'shot') {
    // Frozen staged race; only the rain/lightning clock moves.
    const shotRace = race;
    if (shotRace) {
      if (shotRace.flash > 0) shotRace.flash = Math.max(0, shotRace.flash - dt * 2.2);
      renderRace(ctx, shotRace, { w: W, h: H, time: viewTime, camFar: false, camHigh: false, lean: 0, braking: false, camZOff: shotRace.camZOff || 0, shake: shotRace.shake || 0 });
      updateHud(hud, shotRace);
      if (shotRace.phase === 'countdown') showCountdown(hud, shotRace);
      else hideCountdown(hud);
      minimapTimer += dt;
      if (minimapTimer > 0.12) { minimapTimer = 0; drawMinimap(hud, shotRace); }
    }
    return;
  }

  if (screen === 'menu') {
    if (!menuRace) menuRace = stageShot('cover', seedParam);
    renderRace(ctx, menuRace, { w: W, h: H, time: viewTime, camFar: false, camHigh: false, lean: 0, braking: false, camZOff: menuRace.camZOff || 0 });
    return;
  }

  if (!race) return;

  if (screen === 'countdown') {
    acc += dt;
    while (acc >= 1 / 60) { acc -= 1 / 60; stepRace(race, { up: false, down: false, left: false, right: false, drift: false, boost: false }, 1 / 60); }
    drainEvents();
    showCountdown(hud, race);
    setEngine(audio, 0.1, false);
    if (race.phase === 'racing') {
      screen = 'racing';
      hideCountdown(hud);
    }
  } else if (screen === 'racing') {
    acc += dt;
    let steps = 0;
    while (acc >= 1 / 60 && steps < 5) {
      acc -= 1 / 60;
      steps++;
      stepRace(race, readInput(input), 1 / 60);
    }
    drainEvents();
    hideCountdown(hud);
    const ratio = Math.min(1, race.player.speed / race.player.car.topSpeed);
    setEngine(audio, ratio, race.player.boosting > 0);
  } else if (screen === 'paused' || screen === 'finished') {
    drainEvents();
  }

  const driving = readInput(input);
  renderRace(ctx, race, {
    w: W, h: H, time: viewTime, camFar, camHigh,
    lean: (driving.right ? 1 : 0) - (driving.left ? 1 : 0),
    braking: driving.down,
    shake: race.shake || 0, // boost jolt / collision jolt, decayed in stepRace
  });
  updateHud(hud, race);
  minimapTimer += dt;
  if (minimapTimer > 0.12) { minimapTimer = 0; drawMinimap(hud, race); }
}

// --- shot mode: stage, render once, announce readiness ---
if (shotName && SHOT_NAMES.includes(shotName)) {
  screen = 'shot';
  race = stageShot(shotName, seedParam);
  show(hud.menu, false);
  document.getElementById('hud').classList.remove('hidden');
  if (shotName === 'finish') showResults(hud, race);
  requestAnimationFrame(frame);
  // The first rendered frame is the screenshot: wait a beat for fonts and
  // the rain to settle, then flag readiness for the CDP driver.
  setTimeout(() => { window.__shotReady = true; }, 450);
} else {
  menuRace = stageShot('cover', seedParam);
  show(hud.menu, true);
  document.getElementById('hud').classList.add('hidden');
  requestAnimationFrame(frame);
}
