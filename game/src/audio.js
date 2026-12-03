// MONSOON GP — audio: every sound is synthesized with WebAudio, no files.
// Each sound that really starts an oscillator or a noise source bumps its
// counter in `audio.starts`, so the E2E probe can prove the game is not
// silent: engine, skid, boost, countdown, checkpoint, finish, rain, thunder.
// SPDX-License-Identifier: MIT

/** Fresh counter object: one count per sound, all starting at zero. */
export function freshStarts() {
  return { engine: 0, skid: 0, boost: 0, countdown: 0, checkpoint: 0, finish: 0, rain: 0, thunder: 0, brake: 0, overtake: 0, duel: 0, shortcut: 0 };
}

/**
 * Create the audio state. Nothing audible happens until unlock() runs from
 * a real user gesture (key or click); in Node (no window) every call is a
 * harmless no-op so the harness can import this module safely.
 */
export function createAudio() {
  const audio = {
    ctx: null,
    master: null,
    muted: false,
    starts: freshStarts(),
    engineNodes: null,
    rainNodes: null,
    unlocked: false,
  };
  return audio;
}

function ensureCtx(audio) {
  if (typeof window === 'undefined') return null;
  if (!audio.ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    audio.ctx = new AC();
    audio.master = audio.ctx.createGain();
    audio.master.gain.value = audio.muted ? 0 : 0.5;
    audio.master.connect(audio.ctx.destination);
  }
  if (audio.ctx.state === 'suspended') audio.ctx.resume();
  audio.unlocked = true;
  return audio.ctx;
}

/** Call from the first keydown / click: creates and resumes the context. */
export function unlockAudio(audio) {
  ensureCtx(audio);
}

/** Mute toggle: returns the new muted state. */
export function setMuted(audio, muted) {
  audio.muted = muted;
  if (audio.master) audio.master.gain.value = muted ? 0 : 0.5;
  return muted;
}

/** A short oscillator blip with an envelope; counts one start. */
function blip(audio, key, freq, dur, type, vol, slideTo) {
  const ctx = ensureCtx(audio);
  if (!ctx || audio.muted) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type || 'sine';
  osc.frequency.setValueAtTime(freq, ctx.currentTime);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + dur);
  gain.gain.setValueAtTime(vol || 0.25, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
  osc.connect(gain);
  gain.connect(audio.master);
  osc.start();
  osc.stop(ctx.currentTime + dur + 0.05);
  audio.starts[key]++;
}

/** A burst of filtered noise; counts one start. */
function noiseBurst(audio, key, dur, filterFreq, vol, type) {
  const ctx = ensureCtx(audio);
  if (!ctx || audio.muted) return;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = type || 'bandpass';
  filter.frequency.value = filterFreq;
  filter.Q.value = 0.8;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(vol, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(audio.master);
  src.start();
  audio.starts[key]++;
}

/** Engine hum: two detuned oscillators whose pitch follows the speed. */
export function startEngine(audio) {
  const ctx = ensureCtx(audio);
  if (!ctx || audio.engineNodes) return;
  const osc1 = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  osc1.type = 'sawtooth';
  osc2.type = 'square';
  osc1.frequency.value = 70;
  osc2.frequency.value = 105;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 900;
  const gain = ctx.createGain();
  gain.gain.value = audio.muted ? 0 : 0.12;
  osc1.connect(filter);
  osc2.connect(filter);
  filter.connect(gain);
  gain.connect(audio.master);
  osc1.start();
  osc2.start();
  audio.starts.engine += 2;
  audio.engineNodes = { osc1, osc2, filter, gain };
}

/** Engine pitch and loudness follow speed ratio 0..1 and boost. */
export function setEngine(audio, ratio, boosting) {
  const n = audio.engineNodes;
  if (!n || !audio.ctx) return;
  const base = 55 + ratio * 165 + (boosting ? 45 : 0);
  n.osc1.frequency.setTargetAtTime(base, audio.ctx.currentTime, 0.08);
  n.osc2.frequency.setTargetAtTime(base * 1.5, audio.ctx.currentTime, 0.08);
  n.filter.frequency.setTargetAtTime(600 + ratio * 1600, audio.ctx.currentTime, 0.1);
  n.gain.gain.setTargetAtTime(audio.muted ? 0 : 0.09 + ratio * 0.07, audio.ctx.currentTime, 0.1);
}

/** Stop the engine hum (race over, back to menu). */
export function stopEngine(audio) {
  const n = audio.engineNodes;
  if (!n) return;
  try { n.osc1.stop(); n.osc2.stop(); } catch (e) { /* already stopped */ }
  audio.engineNodes = null;
}

/** Tyre skid while drifting. */
export function sfxSkid(audio) {
  noiseBurst(audio, 'skid', 0.28, 1400, 0.16, 'bandpass');
}

/** Boost whoosh: rising filtered noise. */
export function sfxBoost(audio) {
  noiseBurst(audio, 'boost', 0.7, 900, 0.3, 'bandpass');
  blip(audio, 'boost', 220, 0.5, 'sine', 0.12, 660);
}

/** Countdown beep (final = true plays the higher GO beep). */
export function sfxCountdown(audio, final) {
  blip(audio, 'countdown', final ? 880 : 440, final ? 0.5 : 0.22, 'square', 0.2);
}

/** Lap / checkpoint chime: two bright notes. */
export function sfxCheckpoint(audio) {
  blip(audio, 'checkpoint', 660, 0.16, 'sine', 0.22);
  const ctx = audio.ctx;
  if (!ctx || audio.muted) return;
  setTimeout(() => blip(audio, 'checkpoint', 990, 0.3, 'sine', 0.22), 110);
}

/** Finish fanfare: a rising four-note arpeggio. */
export function sfxFinish(audio) {
  [523, 659, 784, 1047].forEach((f, i) => {
    setTimeout(() => blip(audio, 'finish', f, 0.35, 'triangle', 0.25), i * 130);
  });
}

/** Rain loop: looping filtered noise, started once per wet lap. */
export function startRain(audio) {
  const ctx = ensureCtx(audio);
  if (!ctx || audio.rainNodes) return;
  const len = ctx.sampleRate * 2;
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    last = (last + 0.02 * white) / 1.02; // pink-ish
    data[i] = last * 3.2;
  }
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = 2400;
  filter.Q.value = 0.4;
  const gain = ctx.createGain();
  gain.gain.value = audio.muted ? 0 : 0.1;
  src.connect(filter);
  filter.connect(gain);
  gain.connect(audio.master);
  src.start();
  audio.starts.rain++;
  audio.rainNodes = { src, gain };
}

/** Stop the rain loop (back to a dry lap, or to the menu). */
export function stopRain(audio) {
  const n = audio.rainNodes;
  if (!n) return;
  try { n.src.stop(); } catch (e) { /* already stopped */ }
  audio.rainNodes = null;
}

/** Thunder: a long low rumble after a lightning flash. */
export function sfxThunder(audio) {
  noiseBurst(audio, 'thunder', 1.6, 140, 0.4, 'lowpass');
}

/** Brake squeal: a high falling tone when a perfect brake lands. */
export function sfxBrake(audio) {
  // 1900 -> 900 Hz: the classic tyre-squeal slide, quiet so it sits
  // under the engine instead of over it.
  blip(audio, 'brake', 1900, 0.4, 'sawtooth', 0.1, 900);
  noiseBurst(audio, 'brake', 0.3, 2200, 0.1, 'highpass');
}

/** Overtake chime: two bright rising notes when a position is gained. */
export function sfxOvertake(audio) {
  blip(audio, 'overtake', 880, 0.14, 'triangle', 0.22);
  const ctx = audio.ctx;
  if (!ctx || audio.muted) return;
  setTimeout(() => blip(audio, 'overtake', 1318, 0.28, 'triangle', 0.22), 110);
}

/** Duel-boost sting: a fast rising whoosh + high chirp when a duel pass
 * fires the OVERTAKE BOOST — brighter and quicker than the plain
 * overtake chime, so the two never sound alike. */
export function sfxDuel(audio) {
  noiseBurst(audio, 'duel', 0.4, 1600, 0.2, 'bandpass');
  blip(audio, 'duel', 660, 0.12, 'square', 0.14, 1320);
  const ctx = audio.ctx;
  if (!ctx || audio.muted) return;
  setTimeout(() => blip(audio, 'duel', 1760, 0.22, 'triangle', 0.2), 90);
}

/** Shortcut thump: a low dirt kick + gravel spray when the hairpin cut
 * lands — the sound of leaving the asphalt behind. */
export function sfxShortcut(audio) {
  blip(audio, 'shortcut', 190, 0.3, 'sine', 0.3, 80);
  noiseBurst(audio, 'shortcut', 0.45, 500, 0.22, 'lowpass');
}

/** All SFX as one object, for the CDP probe (window.__mgpSfx). */
export const SFX = {
  sfxEngine: (a) => { startEngine(a); setEngine(a, 0.6, false); },
  sfxEngineStop: (a) => { stopEngine(a); },
  sfxSkid,
  sfxBoost,
  sfxCountdown: (a) => { sfxCountdown(a, false); sfxCountdown(a, true); },
  sfxCheckpoint,
  sfxFinish,
  sfxRain: (a) => { startRain(a); },
  sfxRainStop: (a) => { stopRain(a); },
  sfxThunder,
  sfxBrake,
  sfxOvertake,
  sfxDuel,
  sfxShortcut,
};
