// MONSOON GP — hud: the DOM overlay. Lap, position, speed, race time,
// boost meter, weather, sector, minimap, banners, feat toasts, countdown
// lights, menu wiring and the results screen.
// SPDX-License-Identifier: MIT
import { kmh } from './player.js';
import { TOTAL_LAPS } from './race.js';
import { FEATS } from './feats.js';
import { sectorAt, roadXAt } from './track.js';

/** Format seconds as m:ss.t */
export function fmtTime(t) {
  if (t == null || !Number.isFinite(t)) return '--:--.-';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

/** Grab the HUD elements from the page. */
export function createHud() {
  const $ = (id) => document.getElementById(id);
  return {
    lap: $('hud-lap'),
    pos: $('hud-pos'),
    speed: $('hud-speed'),
    time: $('hud-time'),
    boostFill: $('boost-fill'),
    boostLabel: $('boost-label'),
    weather: $('hud-weather'),
    sector: $('hud-sector'),
    minimap: $('minimap'),
    banner: $('banner'),
    toast: $('toast'),
    brakeChip: $('brake-chip'),
    slipChip: $('slip-chip'),
    countdown: $('countdown'),
    lights: [$('light-1'), $('light-2'), $('light-3')],
    go: $('go-label'),
    menu: $('menu'),
    results: $('results'),
    paused: $('paused'),
    help: $('help'),
    minimapWrap: $('minimap-wrap'),
  };
}

let bannerTimer = 0;

/** Show a big centre banner for a few seconds. */
export function showBanner(hud, text, sub) {
  if (!hud.banner) return;
  hud.banner.innerHTML = sub ? `${text}<span>${sub}</span>` : text;
  hud.banner.classList.add('show');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => hud.banner.classList.remove('show'), 2400);
}

let toastTimer = 0;

/** A small toast (used for feat unlocks). */
export function showToast(hud, text) {
  if (!hud.toast) return;
  hud.toast.textContent = text;
  hud.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => hud.toast.classList.remove('show'), 2600);
}

/** Countdown lights: lit = 4 - stage (stage 3,2,1), GO at stage 0. */
export function showCountdown(hud, race) {
  if (!hud.countdown) return;
  const stage = race.countdownStage;
  hud.countdown.classList.add('show');
  hud.lights.forEach((el, i) => {
    if (!el) return;
    el.classList.toggle('lit', stage <= 3 - i && stage >= 1);
    el.classList.toggle('go', stage === 0);
  });
  if (hud.go) hud.go.textContent = stage === 0 ? 'GO!' : '';
}

export function hideCountdown(hud) {
  if (hud.countdown) hud.countdown.classList.remove('show');
}

/** Per-frame HUD update from the race state. */
export function updateHud(hud, race) {
  const p = race.player;
  if (hud.lap) hud.lap.textContent = `LAP ${Math.min(p.lap, TOTAL_LAPS)}/${TOTAL_LAPS}`;
  if (hud.pos) hud.pos.textContent = `P${p.position || 8}/${race.rivals.length + 1}`;
  if (hud.speed) hud.speed.textContent = `${kmh(p.speed)}`;
  if (hud.time) hud.time.textContent = fmtTime(race.time);
  if (hud.boostFill) hud.boostFill.style.width = `${Math.round(p.boost)}%`;
  if (hud.boostLabel) {
    hud.boostLabel.textContent = p.boosting > 0 ? 'BOOST!' : p.boost >= 99 ? 'BOOST MAX' : 'BOOST';
    hud.boostLabel.classList.toggle('full', p.boost >= 99 || p.boosting > 0);
  }
  if (hud.weather) {
    hud.weather.textContent = race.weather.name;
    hud.weather.className = 'chip weather-' + race.weather.name.split(' ')[0].toLowerCase();
  }
  if (hud.sector) hud.sector.textContent = sectorAt(race.track, race.player.z);
  // Brake cue: flashing chip while the driver is too fast for the corner
  // ahead; slipstream chip while drafting a rival for trickle boost.
  // Both chips live inside #hud, so they only show while racing.
  if (hud.brakeChip) hud.brakeChip.classList.toggle('show', race.phase === 'racing' && race.brakeCue === true);
  if (hud.slipChip) hud.slipChip.classList.toggle('show', race.phase === 'racing' && race.player.slipstreaming === true);
}

/** Draw the track outline and the car dots on the minimap canvas. */
export function drawMinimap(hud, race) {
  const canvas = hud.minimap;
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  const segs = race.track.segments;
  // Plan view: lateral world x against distance along the track (z), so
  // the circuit's winding shape reads instead of a flat line (world y is
  // only height, which barely changes over a lap).
  let minX = Infinity, maxX = -Infinity;
  for (let i = 0; i < segs.length; i += 2) {
    minX = Math.min(minX, segs[i].x1);
    maxX = Math.max(maxX, segs[i].x1);
  }
  const minZ = 0;
  const maxZ = race.track.length;
  const pad = 12;
  const sx = (W - pad * 2) / Math.max(1, maxX - minX);
  const sy = (H - pad * 2) / Math.max(1, maxZ - minZ);
  // Non-uniform scale: the circuit is ~8x longer than it is wide, so the
  // lateral axis is stretched to fill the box — the winding reads like a
  // track map instead of a thin line.
  const ox = pad;
  const oy = pad;
  const px = (x) => ox + (x - minX) * sx;
  const py = (z) => oy + (z - minZ) * sy;

  ctx.clearRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i < segs.length; i += 2) {
    const x = px(segs[i].x1);
    const y = py(segs[i].z);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.stroke();
  // Start/finish tick.
  ctx.fillStyle = '#fff';
  ctx.fillRect(px(segs[0].x1) - 3, py(segs[0].z) - 3, 6, 6);
  // Dots: rivals first, player on top.
  const dot = (car, r, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(px(roadXAt(race.track, car.z)), py(car.z), r, 0, Math.PI * 2);
    ctx.fill();
  };
  for (const r of race.rivals) dot(r, 3, r.color);
  dot(race.player, 4.5, '#ffcf3f');
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(px(roadXAt(race.track, race.player.z)), py(race.player.z), 4.5, 0, Math.PI * 2);
  ctx.stroke();
}

/** Fill and show the results screen from race.results. */
export function showResults(hud, race) {
  const res = race.results;
  if (!res || !hud.results) return;
  const set = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };
  const ord = ['1ST', '2ND', '3RD', '4TH', '5TH', '6TH', '7TH', '8TH'];
  set('res-title', res.position === 1 ? '🏆 YOU WIN!' : `${ord[res.position - 1]} PLACE`);
  set('res-position', `${ord[res.position - 1]} / ${res.total}`);
  set('res-total-time', fmtTime(res.totalTime));
  set('res-best-lap', fmtTime(res.bestLap));
  set('res-margin', res.margin != null ? `Won by ${res.margin.toFixed(2)}s` : res.position === 1 ? 'Photo finish!' : '');
  const orderEl = document.getElementById('res-order');
  if (orderEl) {
    orderEl.innerHTML = res.order.map((c, i) => {
      const t = c.time != null ? fmtTime(c.time) : `LAP ${c.lap}`;
      const me = c.name === 'YOU' ? ' class="me"' : '';
      return `<div${me}><span class="pos">${i + 1}</span><span class="dot" style="background:${c.color}"></span><span class="nm">${c.name}</span><span class="tm">${t}</span></div>`;
    }).join('');
  }
  const featsEl = document.getElementById('res-feats');
  if (featsEl) {
    const got = FEATS.filter((f) => race.featsUnlocked.includes(f.id));
    featsEl.innerHTML = got.length
      ? got.map((f) => `<span class="feat-chip">★ ${f.name}</span>`).join('')
      : '<span class="feat-chip dim">No feats this race — drift more, draft more.</span>';
  }
  hud.results.classList.add('show');
}
