// MONSOON GP — browser E2E + screenshot driver over CDP (headless Chrome).
// Usage: node tests/cdp.mjs <base-url> <out-dir> [small-dir]
//  - captures the 4 ?shot= scenes as JPEG 1280x720 into <out-dir>
//  - captures the same scenes small (768x432 cover, 640x360 rest) into [small-dir]
//  - plays the real game with dispatched keys/mouse, collects console errors
//  - probes every SFX for real oscillator starts (window.__mgpAudio.starts)
// SPDX-License-Identifier: MIT
import { writeFileSync, mkdirSync } from 'node:fs';

const [base, outDir, smallDir] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
if (smallDir) mkdirSync(smallDir, { recursive: true });

const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const page = list.find(t => t.type === 'page');
if (!page) throw new Error('no debuggable page found');
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const consoleErrors = [];
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const mid = ++id;
  pending.set(mid, { resolve, reject });
  ws.send(JSON.stringify({ id: mid, method, params }));
});
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    consoleErrors.push('EXCEPTION: ' + JSON.stringify(msg.params.exceptionDetails).slice(0, 500));
  }
  if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
    consoleErrors.push('CONSOLE ERROR: ' + msg.params.args.map(a => a.value ?? a.description ?? '').join(' ').slice(0, 300));
  }
};
await new Promise(r => ws.onopen = r);
await send('Runtime.enable');
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

async function evalJs(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('eval failed: ' + JSON.stringify(r.exceptionDetails).slice(0, 400));
  return r.result.value;
}
async function nav(url) {
  await send('Page.navigate', { url });
  for (let i = 0; i < 100; i++) {
    await new Promise(r => setTimeout(r, 100));
    const ready = await evalJs(`window.__shotReady === true || (window.__mgpGame && document.readyState === 'complete')`).catch(() => false);
    if (ready) return;
  }
  throw new Error('page never ready: ' + url);
}
async function key(code, keyName, type = 'keyDown') {
  await send('Input.dispatchKeyEvent', { type, code, key: keyName, windowsVirtualKeyCode: keyName.length === 1 ? keyName.toUpperCase().charCodeAt(0) : 0 });
  if (type === 'keyDown') await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: keyName });
  await new Promise(r => setTimeout(r, 120));
}
async function holdKey(code, keyName, ms) {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code, key: keyName });
  await new Promise(r => setTimeout(r, ms));
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: keyName });
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ---- 1. Screenshots (full size) ----
const shots = [['cover', '1-cover.jpg'], ['race', '2-race.jpg'], ['boost', '3-boost.jpg'], ['finish', '4-finish.jpg']];
for (const [name, file] of shots) {
  await nav(`${base}?shot=${name}&seed=1`);
  await sleep(500);
  const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 88 });
  writeFileSync(`${outDir}/${file}`, Buffer.from(shot.data, 'base64'));
  console.log(`SHOT ${file} captured`);
}

// ---- 1b. Small versions for the readability check ----
if (smallDir) {
  await send('Emulation.setDeviceMetricsOverride', { width: 768, height: 432, deviceScaleFactor: 1, mobile: false });
  await nav(`${base}?shot=cover&seed=1`);
  await sleep(500);
  let shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 88 });
  writeFileSync(`${smallDir}/1-cover-small.jpg`, Buffer.from(shot.data, 'base64'));
  await send('Emulation.setDeviceMetricsOverride', { width: 640, height: 360, deviceScaleFactor: 1, mobile: false });
  for (const [name, file] of shots.slice(1)) {
    await nav(`${base}?shot=${name}&seed=1`);
    await sleep(500);
    shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 88 });
    writeFileSync(`${smallDir}/${file.replace('.jpg', '-small.jpg')}`, Buffer.from(shot.data, 'base64'));
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  console.log('SMALL shots captured');
}

// ---- 2. Real gameplay E2E ----
await nav(`${base}?seed=20261203`);
await sleep(500);
console.log('screen at load:', await evalJs('window.__mgpGame.screen'));
// Counters from the very start, so the engine start at GO is inside the
// real-play window (not before it).
const startsBefore = await evalJs('window.__mgpAudio.starts');
// Every key the game knows, each pressed once (P twice: pause then resume
// is covered later; M once here mutes, unmuted again before the playtest).
const keysToPress = [
  ['Enter', 'Enter'],
  ['KeyW', 'w'], ['KeyA', 'a'], ['KeyS', 's'], ['KeyD', 'd'],
  ['ArrowUp', 'ArrowUp'], ['ArrowLeft', 'ArrowLeft'], ['ArrowDown', 'ArrowDown'], ['ArrowRight', 'ArrowRight'],
  ['Space', ' '], ['ShiftLeft', 'Shift'], ['KeyP', 'p'], ['KeyP', 'p'],
  ['KeyM', 'm'], ['KeyB', 'b'], ['KeyE', 'e'], ['KeyQ', 'q'], ['KeyH', 'h'], ['KeyH', 'h'],
  ['KeyR', 'r'], ['Escape', 'Escape'],
];
for (const [code, k] of keysToPress) await key(code, k);
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 640, y: 360, button: 'left', clickCount: 1 });
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 640, y: 360, button: 'left', clickCount: 1 });
await sleep(300);
// Get the game into a real racing state, whatever the battery left behind.
for (let i = 0; i < 40; i++) {
  const screen = await evalJs('window.__mgpGame.screen');
  if (screen === 'racing') break;
  if (screen === 'paused') await key('KeyP', 'p');
  else if (screen === 'menu' || screen === 'finished') await key('Enter', 'Enter');
  else await sleep(500); // countdown: wait it out
}
console.log('screen before playtest:', await evalJs('window.__mgpGame.screen'));
await evalJs('window.__mgpAudio.muted = false');
// 20 s of real play: hold gas and steer with the road — read the average
// curve of the next 10 segments and hold the matching steering key, the
// way a driver follows the bends, with drift and boost on the straights.
const curveExpr = `(() => { const g = window.__mgpGame.race; const segs = g.track.segments; let s = 0; const base = Math.floor(g.player.z / 200); for (let i = 0; i < 10; i++) s += segs[(base + i) % segs.length].curve; return s / 10; })()`;
await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'ArrowUp', key: 'ArrowUp' });
let steerHeld = null; // 'left' | 'right' | null
async function setSteer(want) {
  if (want === steerHeld) return;
  if (steerHeld === 'left') await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'ArrowLeft', key: 'ArrowLeft' });
  if (steerHeld === 'right') await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'ArrowRight', key: 'ArrowRight' });
  if (want === 'left') await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'ArrowLeft', key: 'ArrowLeft' });
  if (want === 'right') await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'ArrowRight', key: 'ArrowRight' });
  steerHeld = want;
}
for (let i = 0; i < 40; i++) {
  const curve = await evalJs(curveExpr);
  await setSteer(curve > 0.4 ? 'right' : curve < -0.4 ? 'left' : null);
  // Drift on the bends, boost on the straights.
  if (Math.abs(curve) > 1.2) {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Space', key: ' ' });
    await sleep(400);
    await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Space', key: ' ' });
  } else {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'ShiftLeft', key: 'Shift' });
    await sleep(300);
    await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'ShiftLeft', key: 'Shift' });
  }
  await sleep(100);
}
await setSteer(null);
await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'ArrowUp', key: 'ArrowUp' });
const state = await evalJs(`({ screen: window.__mgpGame.screen, phase: window.__mgpGame.race.phase, lap: window.__mgpGame.race.player.lap, pos: window.__mgpGame.race.player.position, speed: Math.round(window.__mgpGame.race.player.speed), kmh: Math.round(window.__mgpGame.race.player.speed * 0.04), time: +window.__mgpGame.race.time.toFixed(1), z: Math.round(window.__mgpGame.race.player.z), muted: window.__mgpAudio.muted, camFar: window.__mgpGame.camFar, camHigh: window.__mgpGame.camHigh, minimapOn: window.__mgpGame.minimapOn })`);
console.log('E2E state after 20s play:', JSON.stringify(state));
const startsAfter = await evalJs('window.__mgpAudio.starts');
const liveStarts = {};
for (const k of Object.keys(startsAfter)) liveStarts[k] = startsAfter[k] - (startsBefore[k] || 0);
console.log('SFX starts during real play:', JSON.stringify(liveStarts));

// ---- 2b. Mechanics probe: duel + overtake boost, then shortcut ----
// Teleport the player alongside a rival (a real pass through the live
// game loop, not a unit test) and then onto the hairpin dirt lane.
const mechSetup = await evalJs(`(() => {
  const g = window.__mgpGame;
  const race = g.race;
  if (!race || g.screen !== 'racing') return { error: 'not racing: ' + g.screen };
  const cands = [...race.rivals].filter(r => !r.finished && r.z > 3000);
  if (!cands.length) return { error: 'no rival ahead to duel' };
  const r = cands.sort((a, b) => b.z - a.z)[0];
  const p = race.player;
  p.z = r.z - 1500;
  p.x = Math.max(-0.85, Math.min(0.85, r.x > 0 ? r.x - 0.45 : r.x + 0.45));
  p.speed = 6500;
  return { rival: r.name, rz: Math.round(r.z), pz: Math.round(p.z), px: +p.x.toFixed(2) };
})()`);
console.log('MECHANICS duel setup:', JSON.stringify(mechSetup));
let duelSeen = false;
let boostBefore = 0;
if (!mechSetup.error) {
  boostBefore = await evalJs('window.__mgpGame.race.stats.overtakeBoosts');
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'ArrowUp', key: 'ArrowUp' });
  for (let i = 0; i < 10; i++) {
    await sleep(200);
    if (await evalJs('window.__mgpGame.race.player.dueling')) duelSeen = true;
  }
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'ArrowUp', key: 'ArrowUp' });
}
const duelState = await evalJs(`({ dueling: window.__mgpGame.race.player.dueling, pos: window.__mgpGame.race.player.position, overtakeBoosts: window.__mgpGame.race.stats.overtakeBoosts, overtakes: window.__mgpGame.race.stats.overtakes, gapAhead: window.__mgpGame.race.gapAheadSec, gapBehind: window.__mgpGame.race.gapBehindSec })`);
console.log('MECHANICS duel:', JSON.stringify({ duelSeen, boostBefore, boostAfter: duelState.overtakeBoosts, ...duelState }));
// Shortcut: drop the player onto the hairpin dirt lane and hold right.
await evalJs(`(() => {
  const race = window.__mgpGame.race;
  const p = race.player;
  p.z = 320 * 200; p.x = 0.95; p.speed = 6000;
  return true;
})()`);
await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'ArrowUp', key: 'ArrowUp' });
await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'ArrowRight', key: 'ArrowRight' });
await sleep(3000);
await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'ArrowUp', key: 'ArrowUp' });
await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'ArrowRight', key: 'ArrowRight' });
const scState = await evalJs(`({ shortcuts: window.__mgpGame.race.stats.shortcuts, z: Math.round(window.__mgpGame.race.player.z), onShortcut: window.__mgpGame.race.player.onShortcut, screen: window.__mgpGame.screen })`);
console.log('MECHANICS shortcut:', JSON.stringify(scState));

// ---- 3. SFX probe: call every SFX, count oscillator starts ----
// v3 adds sfxDuel (overtake boost) and sfxShortcut (hairpin cut).
await evalJs('window.__mgpAudio.muted = false');
const probe = await evalJs(`(() => {
  const a = window.__mgpAudio;
  // Stop the loops first: a running engine / rain cannot start again,
  // so the probe would count zero for a sound that is already playing.
  window.__mgpSfx.sfxEngineStop(a); window.__mgpSfx.sfxRainStop(a);
  const before = { ...a.starts };
  const s = window.__mgpSfx;
  s.sfxEngine(a); s.sfxSkid(a); s.sfxBoost(a); s.sfxCountdown(a);
  s.sfxCheckpoint(a); s.sfxFinish(a); s.sfxRain(a); s.sfxThunder(a);
  s.sfxBrake(a); s.sfxOvertake(a); s.sfxDuel(a); s.sfxShortcut(a);
  return new Promise(res => setTimeout(() => {
    const after = { ...a.starts };
    const out = {};
    for (const k of Object.keys(after)) out[k] = (after[k] || 0) - (before[k] || 0);
    res(out);
  }, 1800));
})()`);
console.log('SFX probe (oscillator starts per SFX):', JSON.stringify(probe));
const silent = Object.entries(probe).filter(([, v]) => v < 1).map(([k]) => k);
console.log('SILENT SFX:', silent.length ? silent.join(', ') : 'none');
console.log('CONSOLE ERRORS:', consoleErrors.length ? consoleErrors.join('\n') : 'none');
const ok = consoleErrors.length === 0 && silent.length === 0 && state.screen === 'racing' && state.speed > 0;
console.log(ok ? 'CDP E2E: PASS' : 'CDP E2E: FAIL');
process.exit(ok ? 0 : 1);
