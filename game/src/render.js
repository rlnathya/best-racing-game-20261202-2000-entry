// MONSOON GP — render: the pseudo-3D road renderer.
// The road is a ribbon of segments projected from the camera to the
// screen; the sky, volcano, sea and roadside sprites are layered behind
// and around it, then the rival cars, the player car and the weather.
// Pure drawing: no game state is changed here.
// SPDX-License-Identifier: MIT
import { SEG_LEN, ROAD_HALF, DRAW_DISTANCE, roadXAt, roadYAt } from './track.js';

/** Sky, ground and road palettes per weather. */
const WEATHER_LOOK = {
  SUNNY: {
    skyTop: '#1e6fc4', skyBot: '#bfe3ff', sun: '#fff3b0',
    ground: '#3f9e4d', groundDark: '#35873f',
    roadLight: '#5a5f6b', roadDark: '#545964',
    rumbleLight: '#e8e8e8', rumbleDark: '#d23b3b',
    fog: null,
  },
  RAIN: {
    skyTop: '#3d4c63', skyBot: '#8fa3bd', sun: '#dfe8f2',
    ground: '#2c6b38', groundDark: '#26592f',
    roadLight: '#4a4f5c', roadDark: '#454a56',
    rumbleLight: '#c9c9c9', rumbleDark: '#b03232',
    fog: 'rgba(160, 180, 200, 0.16)',
  },
  'DUSK STORM': {
    skyTop: '#2a1745', skyBot: '#e8763a', sun: '#ffb347',
    ground: '#2c4636', groundDark: '#243a2c',
    roadLight: '#434752', roadDark: '#3e424d',
    rumbleLight: '#bdbdbd', rumbleDark: '#a82e2e',
    fog: 'rgba(40, 20, 60, 0.22)',
  },
};

/** Draw a filled trapezoid (a road slice) between two screen points. */
function quad(ctx, x1, y1, w1, x2, y2, w2, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1 - w1, y1);
  ctx.lineTo(x1 + w1, y1);
  ctx.lineTo(x2 + w2, y2);
  ctx.lineTo(x2 - w2, y2);
  ctx.closePath();
  ctx.fill();
}

/** A rear-view car, drawn with its wheels at (x, y), width w. */
export function drawCar(ctx, x, y, w, color, dark, opts = {}) {
  const h = w * 0.52;
  const lean = opts.lean || 0;
  ctx.save();
  ctx.translate(x + lean * w * 0.06, y);
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(0, 0, w * 0.52, h * 0.07, 0, 0, Math.PI * 2);
  ctx.fill();
  // Wheels.
  ctx.fillStyle = '#14161a';
  ctx.fillRect(-w * 0.52, -h * 0.22, w * 0.1, h * 0.24);
  ctx.fillRect(w * 0.42, -h * 0.22, w * 0.1, h * 0.24);
  // Body: wide at the bottom, narrower at the top.
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-w * 0.5, -h * 0.08);
  ctx.lineTo(-w * 0.42, -h * 0.62);
  ctx.lineTo(w * 0.42, -h * 0.62);
  ctx.lineTo(w * 0.5, -h * 0.08);
  ctx.closePath();
  ctx.fill();
  // Cabin / rear window.
  ctx.fillStyle = dark;
  ctx.beginPath();
  ctx.moveTo(-w * 0.34, -h * 0.6);
  ctx.lineTo(-w * 0.28, -h * 0.92);
  ctx.lineTo(w * 0.28, -h * 0.92);
  ctx.lineTo(w * 0.34, -h * 0.6);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(180, 220, 255, 0.55)';
  ctx.fillRect(-w * 0.26, -h * 0.88, w * 0.52, h * 0.2);
  // Spoiler.
  ctx.fillStyle = dark;
  ctx.fillRect(-w * 0.46, -h * 0.98, w * 0.92, h * 0.07);
  // Tail lights (bright when braking).
  ctx.fillStyle = opts.braking ? '#ff2e2e' : '#c22020';
  if (opts.braking) { ctx.shadowColor = '#ff2e2e'; ctx.shadowBlur = w * 0.12; }
  ctx.fillRect(-w * 0.44, -h * 0.34, w * 0.2, h * 0.09);
  ctx.fillRect(w * 0.24, -h * 0.34, w * 0.2, h * 0.09);
  ctx.shadowBlur = 0;
  // Number plate.
  if (opts.number) {
    ctx.fillStyle = '#f5f5f5';
    ctx.fillRect(-w * 0.11, -h * 0.3, w * 0.22, h * 0.13);
    ctx.fillStyle = '#111';
    ctx.font = `bold ${Math.max(8, h * 0.11)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(opts.number, 0, -h * 0.235);
  }
  // Drift smoke at the rear wheels.
  if (opts.drifting) {
    ctx.fillStyle = 'rgba(230, 230, 230, 0.5)';
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(-w * 0.47 + i * w * 0.04, -h * 0.1 + i * h * 0.05, w * (0.07 + i * 0.02), 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(w * 0.47 - i * w * 0.04, -h * 0.1 + i * h * 0.05, w * (0.07 + i * 0.02), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

/** One roadside sprite, drawn at screen (x, y) with scale s (px per unit). */
function drawSprite(ctx, kind, x, y, s, time) {
  if (kind === 'palm') {
    const h = 2600 * s;
    const w = 900 * s;
    if (h < 4) return;
    ctx.strokeStyle = '#6b4a26';
    ctx.lineWidth = Math.max(1, 90 * s);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + w * 0.08, y - h * 0.6, x + w * 0.05, y - h);
    ctx.stroke();
    ctx.strokeStyle = '#2f9e44';
    ctx.lineWidth = Math.max(1, 70 * s);
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI * (0.08 + i * 0.18);
      ctx.beginPath();
      ctx.moveTo(x + w * 0.05, y - h);
      ctx.quadraticCurveTo(
        x + w * 0.05 + Math.cos(a) * w * 0.7, y - h + Math.sin(a) * h * 0.32,
        x + w * 0.05 + Math.cos(a) * w * 1.05, y - h + Math.sin(a) * h * 0.62 + h * 0.14,
      );
      ctx.stroke();
    }
  } else if (kind === 'rock') {
    const r = 700 * s;
    if (r < 2) return;
    ctx.fillStyle = '#7d838d';
    ctx.beginPath();
    ctx.ellipse(x, y - r * 0.4, r, r * 0.62, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#5d636d';
    ctx.beginPath();
    ctx.ellipse(x - r * 0.25, y - r * 0.55, r * 0.45, r * 0.3, -0.3, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'lighthouse') {
    const h = 5200 * s;
    const w = 900 * s;
    if (h < 6) return;
    ctx.fillStyle = '#f2ede2';
    ctx.fillRect(x - w / 2, y - h, w, h);
    ctx.fillStyle = '#d23b3b';
    ctx.fillRect(x - w / 2, y - h * 0.72, w, h * 0.16);
    ctx.fillRect(x - w / 2, y - h * 0.38, w, h * 0.16);
    ctx.fillStyle = '#222';
    ctx.fillRect(x - w * 0.32, y - h * 1.06, w * 0.64, h * 0.08);
    const glow = 0.5 + 0.5 * Math.sin(time * 2.4);
    ctx.fillStyle = `rgba(255, 240, 150, ${0.55 + glow * 0.45})`;
    ctx.beginPath();
    ctx.arc(x, y - h * 1.02, w * 0.42, 0, Math.PI * 2);
    ctx.fill();
  }
  // 'gantry' is drawn by drawGantry, not here.
}

/** The checkered start/finish gantry across the road.
 * The name sits on a dark plate ABOVE the checkered bar, in the sky —
 * never inside the bar (where the countdown lights used to cover it)
 * and never below it (where the grid cars cover it) — so "MONSOON GP"
 * always reads in full on the cover shot. */
function drawGantry(ctx, x1, y1, w1, x2, y2, w2) {
  const poleH = (y1 - y2) * 0 + Math.max(10, w1 * 0.55);
  const topH = poleH * 1.38; // poles rise past the bar to hold the plate
  ctx.strokeStyle = '#222';
  ctx.lineWidth = Math.max(2, w1 * 0.03);
  ctx.beginPath();
  ctx.moveTo(x1 - w1 * 1.05, y1);
  ctx.lineTo(x1 - w1 * 1.05, y1 - topH);
  ctx.moveTo(x1 + w1 * 1.05, y1);
  ctx.lineTo(x1 + w1 * 1.05, y1 - topH);
  ctx.stroke();
  const cells = 10;
  const bw = (w1 * 2.1) / cells;
  for (let i = 0; i < cells; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#111' : '#f5f5f5';
    ctx.fillRect(x1 - w1 * 1.05 + i * bw, y1 - poleH, bw, poleH * 0.32);
  }
  // Dark name plate above the checkered bar, white text on it.
  ctx.fillStyle = '#111';
  ctx.fillRect(x1 - w1 * 1.05, y1 - poleH * 1.36, w1 * 2.1, poleH * 0.34);
  ctx.fillStyle = '#fff';
  ctx.font = `bold ${Math.max(10, w1 * 0.09)}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('MONSOON GP', x1, y1 - poleH * 1.19);
}

/**
 * Render one frame. `view` is { w, h, time, camFar, camHigh, lean, braking,
 * camZOff }. camZOff pulls the camera back along the track (negative =
 * behind the player) without moving the player: the grid shot uses it so
 * the finish gantry is visible ahead while the race state stays at z=0.
 */
export function renderRace(ctx, race, view) {
  const W = view.w;
  const H = view.h;
  const track = race.track;
  const p = race.player;
  // Camera shake: a boost or a shunt jolts the whole frame a few pixels.
  const shake = view.shake || 0;
  ctx.save();
  if (shake > 0.01) {
    ctx.translate(
      Math.sin(view.time * 91) * shake * 9,
      Math.cos(view.time * 113) * shake * 6,
    );
  }
  const look = WEATHER_LOOK[race.weather.name] || WEATHER_LOOK.SUNNY;
  const focal = (H * 0.5) / Math.tan(((view.camFar ? 112 : 100) / 2) * Math.PI / 180);
  const camHeight = view.camHigh ? 1500 : 1050;
  const horizonY = H * 0.44;

  const camZ = p.z + (view.camZOff || 0);
  const camX = roadXAt(track, camZ) + p.x * ROAD_HALF;
  const camY = roadYAt(track, camZ) + camHeight;
  const N = track.segments.length;
  const baseSegment = Math.floor(camZ / SEG_LEN);
  const baseWrapped = ((baseSegment % N) + N) % N;
  const offsetInSeg = camZ - baseSegment * SEG_LEN;

  // ---- sky ----
  const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
  sky.addColorStop(0, look.skyTop);
  sky.addColorStop(1, look.skyBot);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, horizonY + 1);

  // Sun / moon glow.
  const sunX = W * 0.78;
  const sunY = H * 0.13;
  const glow = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, H * 0.22);
  glow.addColorStop(0, look.sun);
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(sunX - H * 0.22, sunY - H * 0.22, H * 0.44, H * 0.44);
  ctx.fillStyle = look.sun;
  ctx.beginPath();
  ctx.arc(sunX, sunY, H * 0.045, 0, Math.PI * 2);
  ctx.fill();

  // Clouds, drifting with a slow parallax against the camera.
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  for (let i = 0; i < 6; i++) {
    const cx = (((i * 397 + view.time * (6 + i * 2) - camX * 0.02) % (W + 420)) + W + 420) % (W + 420) - 210;
    const cy = H * (0.08 + (i % 3) * 0.07);
    const cw = 90 + (i % 3) * 55;
    ctx.beginPath();
    ctx.ellipse(cx, cy, cw, cw * 0.26, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Volcano on the left, sea on the right, mountain ridge between them.
  const volcX = W * 0.3 - ((camX * 0.03) % (W * 0.2));
  const volcBase = horizonY;
  const volcH = H * 0.3;
  const volcW = W * 0.34;
  ctx.fillStyle = '#4a3a52';
  ctx.beginPath();
  ctx.moveTo(volcX - volcW, volcBase);
  ctx.lineTo(volcX - volcW * 0.12, volcBase - volcH);
  ctx.lineTo(volcX + volcW * 0.12, volcBase - volcH);
  ctx.lineTo(volcX + volcW, volcBase);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#8a6a72';
  ctx.beginPath();
  ctx.moveTo(volcX - volcW * 0.12, volcBase - volcH);
  ctx.lineTo(volcX + volcW * 0.12, volcBase - volcH);
  ctx.lineTo(volcX + volcW * 0.05, volcBase - volcH * 0.82);
  ctx.lineTo(volcX - volcW * 0.05, volcBase - volcH * 0.82);
  ctx.closePath();
  ctx.fill();
  // Smoke puffs above the crater.
  ctx.fillStyle = 'rgba(220, 215, 205, 0.55)';
  for (let i = 0; i < 3; i++) {
    const sy = volcBase - volcH - 12 - i * 16 - ((view.time * 9 + i * 30) % 48);
    ctx.beginPath();
    ctx.arc(volcX + Math.sin(view.time * 0.7 + i) * 8, sy, 10 + i * 5, 0, Math.PI * 2);
    ctx.fill();
  }
  // Sea band on the right.
  ctx.fillStyle = race.weather.name === 'DUSK STORM' ? '#7a4a8a' : '#2f7fc4';
  ctx.fillRect(W * 0.58, horizonY - H * 0.045, W * 0.42, H * 0.045);
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  for (let i = 0; i < 5; i++) {
    const wy = horizonY - H * 0.04 + i * H * 0.008;
    ctx.fillRect(W * (0.6 + ((i * 0.07 + view.time * 0.01) % 0.3)), wy, W * 0.05, 1.5);
  }
  // Mountain ridge silhouette along the horizon.
  ctx.fillStyle = '#33502f';
  ctx.beginPath();
  ctx.moveTo(0, horizonY);
  for (let i = 0; i <= 10; i++) {
    ctx.lineTo((W / 10) * i, horizonY - (i % 2 === 0 ? H * 0.05 : H * 0.02) - ((i * 37) % 14));
  }
  ctx.lineTo(W, horizonY);
  ctx.closePath();
  ctx.fill();

  // ---- ground ----
  ctx.fillStyle = look.ground;
  ctx.fillRect(0, horizonY, W, H - horizonY);

  // ---- road, far to near ----
  const trackLen = track.length;
  let prev = null;
  for (let n = DRAW_DISTANCE; n >= 0; n--) {
    const segIdx = (baseWrapped + n) % N;
    const seg = track.segments[segIdx];
    const d1 = n * SEG_LEN - offsetInSeg;
    const d2 = d1 + SEG_LEN;
    if (d2 < 220) continue;
    const s1 = focal / Math.max(220, d1);
    const s2 = focal / d2;
    const x1 = W / 2 + s1 * (seg.x1 - camX);
    const y1 = horizonY + s1 * (camY - seg.y1);
    const w1 = s1 * ROAD_HALF;
    const x2 = W / 2 + s2 * (seg.x2 - camX);
    const y2 = horizonY + s2 * (camY - seg.y2);
    const w2 = s2 * ROAD_HALF;
    if (y1 < -H || y2 < -H) { prev = { x: x2, y: y2, w: w2 }; continue; }

    // Rumble strips, then asphalt.
    const rumble = seg.index % 2 === 0 ? look.rumbleLight : look.rumbleDark;
    quad(ctx, x1, y1, w1 * 1.16, x2, y2, w2 * 1.16, rumble);
    const asphalt = seg.boostPad
      ? (seg.index % 2 === 0 ? '#2e6f88' : '#295f78')
      : (seg.index % 2 === 0 ? look.roadLight : look.roadDark);
    quad(ctx, x1, y1, w1, x2, y2, w2, asphalt);
    // Lane dashes and edge lines.
    if (seg.index % 2 === 0) {
      quad(ctx, x1, y1, w1 * 0.02, x2, y2, w2 * 0.02, 'rgba(255,255,255,0.75)');
    }
    quad(ctx, x1 - w1 * 0.97, y1, w1 * 0.015, x2 - w2 * 0.97, y2, w2 * 0.015, 'rgba(255,255,255,0.6)');
    quad(ctx, x1 + w1 * 0.97, y1, w1 * 0.015, x2 + w2 * 0.97, y2, w2 * 0.015, 'rgba(255,255,255,0.6)');
    // Boost-pad chevrons: big, cyan and pulsing, so the pad reads as a
    // pad on the road — not just a tinted stretch of asphalt.
    if (seg.boostPad && seg.index % 3 === 0) {
      const pulse = 0.6 + 0.4 * Math.sin(view.time * 6 + seg.index * 0.7);
      const ch = Math.min(w1 * 0.22, 46); // chevron height, capped
      const cw = Math.min(w1 * 0.5, 170); // chevron half-width, capped
      for (let k = 0; k < 2; k++) {
        const oy = -k * ch * 0.9;
        ctx.fillStyle = k === 0 ? `rgba(34, 230, 255, ${0.35 * pulse})` : `rgba(190, 250, 255, ${pulse})`;
        ctx.beginPath();
        ctx.moveTo(x1 - cw, y1 - ch * 0.4 + oy);
        ctx.lineTo(x1, y1 - ch + oy);
        ctx.lineTo(x1 + cw, y1 - ch * 0.4 + oy);
        ctx.lineTo(x1 + cw, y1 + oy);
        ctx.lineTo(x1, y1 - ch * 0.55 + oy);
        ctx.lineTo(x1 - cw, y1 + oy);
        ctx.closePath();
        ctx.fill();
      }
    }
    // Brake-zone chevrons: yellow, on the road before each big corner.
    if (seg.brakeZone && seg.index % 3 === 0) {
      const ch = Math.min(w1 * 0.2, 40);
      const cw = Math.min(w1 * 0.42, 150);
      ctx.fillStyle = 'rgba(255, 217, 74, 0.92)';
      ctx.beginPath();
      ctx.moveTo(x1 - cw, y1 - ch * 0.4);
      ctx.lineTo(x1, y1 - ch);
      ctx.lineTo(x1 + cw, y1 - ch * 0.4);
      ctx.lineTo(x1 + cw, y1);
      ctx.lineTo(x1, y1 - ch * 0.55);
      ctx.lineTo(x1 - cw, y1);
      ctx.closePath();
      ctx.fill();
    }
    // Skid streaks: while drifting, the car lays rubber on the nearest
    // road slices, right under its rear wheels.
    if (p.drifting && n <= 8) {
      for (const lat of [p.x - 0.38, p.x + 0.38]) {
        const sx1 = W / 2 + s1 * (seg.x1 + lat * ROAD_HALF - camX);
        const sx2 = W / 2 + s2 * (seg.x2 + lat * ROAD_HALF - camX);
        quad(ctx, sx1, y1, w1 * 0.035, sx2, y2, w2 * 0.035, 'rgba(20, 20, 24, 0.55)');
      }
    }
    // Checkered start/finish line painted across the road.
    if (seg.index === 0) {
      const cells = 10;
      for (let i = 0; i < cells; i++) {
        const ax1 = x1 - w1 + (i * 2 * w1) / cells;
        const bx1 = x1 - w1 + ((i + 1) * 2 * w1) / cells;
        const ax2 = x2 - w2 + (i * 2 * w2) / cells;
        const bx2 = x2 - w2 + ((i + 1) * 2 * w2) / cells;
        ctx.fillStyle = i % 2 === 0 ? '#111' : '#f5f5f5';
        ctx.beginPath();
        ctx.moveTo(ax1, y1);
        ctx.lineTo(bx1, y1);
        ctx.lineTo(bx2, y2);
        ctx.lineTo(ax2, y2);
        ctx.closePath();
        ctx.fill();
      }
    }
    // Gantry over the start line.
    if (seg.index === 0) drawGantry(ctx, x1, y1, w1, x2, y2, w2);
    // Roadside sprites on this segment.
    for (const spr of seg.sprites) {
      if (spr.kind === 'gantry') continue;
      const sx = W / 2 + s1 * (seg.x1 + spr.offset * ROAD_HALF - camX);
      const sy = horizonY + s1 * (camY - seg.y1);
      drawSprite(ctx, spr.kind, sx, sy, s1, view.time);
    }
    prev = { x: x2, y: y2, w: w2 };
  }
  void prev;
  void trackLen;

  // ---- rival cars, far to near ----
  const rivals = [...race.rivals]
    .map((r) => {
      let d = (r.z - camZ) % trackLen;
      if (d < 0) d += trackLen;
      return { r, d };
    })
    // Closer than this, a car projects below the screen and only its roof
    // intrudes at the bottom edge; it is under the player's nose anyway.
    .filter(({ d }) => d > 1000 && d < DRAW_DISTANCE * SEG_LEN)
    .sort((a, b) => b.d - a.d);
  for (const { r, d } of rivals) {
    const s = focal / d;
    const wx = roadXAt(track, r.z) + r.x * ROAD_HALF;
    const wy = roadYAt(track, r.z);
    const sx = W / 2 + s * (wx - camX);
    const sy = horizonY + s * (camY - wy);
    const w = s * 760;
    if (w < 3 || sx < -w || sx > W + w || sy < horizonY - 40) continue;
    drawCar(ctx, sx, sy, w, r.color, r.dark, {
      braking: false,
      drifting: false,
      number: r.name === 'YOU' ? '' : undefined,
    });
  }

  // ---- player car ----
  const carW = view.camFar ? 190 : 235;
  const carY = H - 96;
  const carX = W / 2 + (view.lean || 0) * 26;
  drawCar(ctx, carX, carY, carW, p.car.color, p.car.dark, {
    braking: view.braking,
    drifting: p.drifting,
    lean: view.lean || 0,
    number: p.car.name.slice(0, 2),
  });

  // Tyre smoke: puffs billowing off the rear wheels while drifting, and
  // a fading trail for a beat after the drift ends (race.smoke is the
  // logic-side record; the puffs below are its screen-space echo).
  const smokeCount = p.drifting ? 7 : (race.smoke.length > 0 ? 4 : 0);
  for (let i = 0; i < smokeCount; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const age = ((view.time * 1.6 + i * 0.35) % 1);
    const px = carX + side * carW * (0.42 + age * 0.22) + Math.sin(view.time * 7 + i * 2.1) * 6;
    const py = carY - carW * 0.08 - age * carW * 0.55;
    const pr = carW * (0.05 + age * 0.13);
    ctx.fillStyle = `rgba(228, 228, 228, ${0.5 * (1 - age)})`;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Collision sparks: a star-burst at the car's flank while they last.
  // Sparks alternate flanks by seed, so a shunt on either side reads.
  for (const s of race.sparks) {
    const sx = carX + (s.seed % 2 === 0 ? -1 : 1) * carW * 0.42;
    const sy = carY - carW * 0.3;
    for (let k = 0; k < 5; k++) {
      const a = (s.seed * 1.3 + k * (Math.PI * 2 / 5));
      const len = carW * 0.22 * s.life;
      ctx.strokeStyle = `rgba(255, ${200 + Math.floor(40 * s.life)}, 60, ${s.life})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + Math.cos(a) * len, sy + Math.sin(a) * len);
      ctx.stroke();
    }
  }

  // ---- weather overlays ----
  if (look.fog) {
    ctx.fillStyle = look.fog;
    ctx.fillRect(0, 0, W, H);
  }
  if (race.weather.rain) {
    ctx.strokeStyle = 'rgba(210, 228, 255, 0.4)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let i = 0; i < 90; i++) {
      const rx = (i * 127 + view.time * 1500) % (W + 60) - 30;
      const ry = (i * 173 + view.time * 2100) % (H + 40) - 20;
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 7, ry + 26);
    }
    ctx.stroke();
  }
  if (race.weather.name === 'DUSK STORM') {
    ctx.fillStyle = 'rgba(24, 12, 48, 0.16)';
    ctx.fillRect(0, 0, W, H);
    // Headlight cone from the player car.
    const hg = ctx.createLinearGradient(0, carY - carW * 0.5, 0, horizonY);
    hg.addColorStop(0, 'rgba(255, 240, 170, 0.20)');
    hg.addColorStop(1, 'rgba(255, 240, 170, 0)');
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.moveTo(carX - carW * 0.3, carY - carW * 0.42);
    ctx.lineTo(carX + carW * 0.3, carY - carW * 0.42);
    ctx.lineTo(carX + carW * 0.95, horizonY + 40);
    ctx.lineTo(carX - carW * 0.95, horizonY + 40);
    ctx.closePath();
    ctx.fill();
  }
  if (race.flash > 0) {
    ctx.fillStyle = `rgba(255, 255, 255, ${race.flash * 0.4})`;
    ctx.fillRect(0, 0, W, H);
  }
  // Speed lines at high speed (over 280 km/h): streaks at the edges.
  const kmhNow = Math.round(p.speed * 0.04);
  if (kmhNow > 280 && race.phase === 'racing') {
    ctx.strokeStyle = `rgba(255,255,255,${Math.min(0.55, (kmhNow - 280) / 120 + 0.15)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const edge = i % 2 === 0;
      const lx = edge ? (i * 53) % (W * 0.14) : W - ((i * 53) % (W * 0.14));
      const ly = H * 0.3 + ((i * 97 + view.time * 900) % (H * 0.6));
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx + (edge ? -26 : 26), ly + 60);
    }
    ctx.stroke();
  }
  ctx.restore(); // undo the camera-shake translate
}
