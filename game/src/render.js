// Renderer: one canvas, layered paint order — volcano backdrop, track, decals,
// boost pads, skid marks, cars, particles, ash, then the HUD and the screens.
// The HUD lives in a top bar and a side tower so it never covers the road.
import { BOOST_PADS, CARS, CAR_ORDER, LAPS, RULES, TRACK_WIDTH, VIEW } from './config.js';
import { createRandom } from './random.js';
import { pointAt, startProgress, TRACK_SAMPLES } from './track.js';
import { SCREEN_COUNTDOWN, SCREEN_PAUSED, SCREEN_RACE, SCREEN_RESULTS, SCREEN_TITLE } from './game.js';

const HUD_H = 58;

function hexToRgba(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  canvas.width = VIEW.width;
  canvas.height = VIEW.height;

  // Pre-render the static volcano backdrop once: rock gradient, lava cracks,
  // glowing caldera glow in the middle of the ring.
  const bg = document.createElement('canvas');
  bg.width = VIEW.width;
  bg.height = VIEW.height;
  {
    const b = bg.getContext('2d');
    const g = b.createRadialGradient(640, 420, 60, 640, 420, 760);
    g.addColorStop(0, '#2b1a12');
    g.addColorStop(0.45, '#1a1210');
    g.addColorStop(1, '#0d0a0c');
    b.fillStyle = g;
    b.fillRect(0, 0, VIEW.width, VIEW.height);
    // Caldera glow at the centre of the ring.
    const glow = b.createRadialGradient(640, 420, 10, 640, 420, 210);
    glow.addColorStop(0, 'rgba(255, 90, 20, 0.20)');
    glow.addColorStop(0.5, 'rgba(255, 60, 10, 0.07)');
    glow.addColorStop(1, 'rgba(255, 60, 10, 0)');
    b.fillStyle = glow;
    b.fillRect(0, 0, VIEW.width, VIEW.height);
    // Lava cracks: seeded random jagged polylines.
    const rnd = createRandom(1337);
    b.lineCap = 'round';
    for (let i = 0; i < 26; i += 1) {
      let x = rnd.range(80, 1200);
      let y = rnd.range(90, 760);
      b.strokeStyle = `rgba(255, ${Math.floor(rnd.range(70, 130))}, 20, ${rnd.range(0.12, 0.3)})`;
      b.lineWidth = rnd.range(1, 2.6);
      b.beginPath();
      b.moveTo(x, y);
      const segs = Math.floor(rnd.range(3, 7));
      for (let s = 0; s < segs; s += 1) {
        x += rnd.range(-46, 46);
        y += rnd.range(-34, 34);
        b.lineTo(x, y);
      }
      b.stroke();
    }
    // Rock speckles.
    for (let i = 0; i < 900; i += 1) {
      b.fillStyle = `rgba(255,255,255,${rnd.range(0.015, 0.05)})`;
      b.fillRect(rnd.range(0, 1280), rnd.range(0, 800), rnd.range(1, 3), rnd.range(1, 3));
    }
  }

  // The track path, as a Path2D, reused every frame.
  const trackPath = new Path2D();
  trackPath.moveTo(TRACK_SAMPLES[0].x, TRACK_SAMPLES[0].y);
  for (let i = 1; i < TRACK_SAMPLES.length; i += 1) trackPath.lineTo(TRACK_SAMPLES[i].x, TRACK_SAMPLES[i].y);
  trackPath.closePath();

  function drawTrack(g, race) {
    // Lava edge glow under the asphalt.
    g.strokeStyle = 'rgba(255, 84, 20, 0.55)';
    g.lineWidth = TRACK_WIDTH + 14;
    g.lineJoin = 'round';
    g.stroke(trackPath);
    g.strokeStyle = 'rgba(255, 120, 30, 0.22)';
    g.lineWidth = TRACK_WIDTH + 26;
    g.stroke(trackPath);
    // Asphalt.
    g.strokeStyle = '#262230';
    g.lineWidth = TRACK_WIDTH;
    g.stroke(trackPath);
    // Asphalt centre shading + tyre-worn racing line.
    g.strokeStyle = 'rgba(255,255,255,0.05)';
    g.lineWidth = TRACK_WIDTH - 22;
    g.stroke(trackPath);
    // Edge lines.
    g.strokeStyle = 'rgba(255, 220, 180, 0.75)';
    g.lineWidth = 2;
    g.setLineDash([14, 10]);
    g.stroke(trackPath);
    g.setLineDash([]);
    // Kerbs on the tight corners: red/white dashes where the track bends hard.
    for (let i = 0; i < TRACK_SAMPLES.length; i += 8) {
      const s = TRACK_SAMPLES[i];
      if (Math.abs(s.curve) < 0.045) continue;
      const nx = -s.ty;
      const ny = s.tx;
      const side = s.curve > 0 ? -1 : 1;
      g.strokeStyle = (Math.floor(i / 8) % 2 === 0) ? '#e63946' : '#f1faee';
      g.lineWidth = 5;
      g.beginPath();
      const a = TRACK_SAMPLES[(i + 8) % TRACK_SAMPLES.length];
      g.moveTo(s.x + nx * side * (TRACK_WIDTH / 2 - 2), s.y + ny * side * (TRACK_WIDTH / 2 - 2));
      g.lineTo(a.x + -a.ty * side * (TRACK_WIDTH / 2 - 2), a.y + a.tx * side * (TRACK_WIDTH / 2 - 2));
      g.stroke();
    }
    // Start/finish: checkered band across the track.
    const sp = pointAt(startProgress());
    const nx = -sp.ty;
    const ny = sp.tx;
    for (let r = -3; r <= 3; r += 1) {
      for (let c = -1; c <= 1; c += 1) {
        g.fillStyle = (r + c) % 2 === 0 ? '#f8f9fa' : '#111111';
        g.fillRect(sp.x + nx * r * 9 + sp.tx * c * 7 - 4.5, sp.y + ny * r * 9 + sp.ty * c * 7 - 3.5, 9, 7);
      }
    }
    // Boost pads: chevron plates across the road, flashing when collected.
    for (let i = 0; i < BOOST_PADS.length; i += 1) {
      const pad = BOOST_PADS[i];
      const p = pointAt(pad.t);
      const flash = race.padFlash.get(i) ?? 0;
      g.save();
      g.translate(p.x, p.y);
      g.rotate(Math.atan2(p.ty, p.tx));
      g.fillStyle = flash > 0 ? 'rgba(0, 229, 255, 0.95)' : 'rgba(0, 180, 216, 0.55)';
      g.fillRect(-14, -TRACK_WIDTH / 2 + 4, 28, TRACK_WIDTH - 8);
      g.fillStyle = flash > 0 ? '#ffffff' : '#90e0ef';
      for (let k = -1; k <= 1; k += 1) {
        g.beginPath();
        g.moveTo(-6 + k * 0, -18 + k * 0);
        g.moveTo(-8, -14); g.lineTo(2, 0); g.lineTo(-8, 14); g.lineTo(-2, 0); g.closePath();
        g.fill();
      }
      g.restore();
      if (flash <= 0) {
        g.fillStyle = 'rgba(144, 224, 239, 0.9)';
        g.font = 'bold 10px system-ui, sans-serif';
        g.textAlign = 'center';
        g.fillText('BOOST', p.x, p.y - TRACK_WIDTH / 2 - 6);
      }
    }
  }

  // Three distinct silhouettes, one per car (criterion 4: cars told apart by
  // silhouette, not just colour). CINDER is the balanced all-rounder;
  // MAGMA is a long dart with a swept wing; BASALT is short, wide, big-winged.
  function bodyPath(g, spec) {
    g.beginPath();
    if (spec.id === 'magma') {
      g.moveTo(21, 0); g.lineTo(11, -6); g.lineTo(-12, -7); g.lineTo(-18, -4);
      g.lineTo(-18, 4); g.lineTo(-12, 7); g.lineTo(11, 6); g.closePath();
    } else if (spec.id === 'basalt') {
      g.moveTo(15, 0); g.lineTo(9, -10); g.lineTo(-12, -11); g.lineTo(-15, -6);
      g.lineTo(-15, 6); g.lineTo(-12, 11); g.lineTo(9, 10); g.closePath();
    } else {
      g.moveTo(17, 0); g.lineTo(9, -7); g.lineTo(-13, -8); g.lineTo(-16, -4);
      g.lineTo(-16, 4); g.lineTo(-13, 8); g.lineTo(9, 7); g.closePath();
    }
  }

  function drawCarBody(g, spec, withWing) {
    // Shadow + body, drawn in the car's local frame (facing +x).
    const wing = spec.id === 'magma' ? 0.8 : spec.id === 'basalt' ? 1.25 : 1;
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.beginPath();
    g.ellipse(1, 3, 19, 11, 0, 0, Math.PI * 2);
    g.fill();
    // Wheels.
    g.fillStyle = '#0b0b0d';
    const wl = spec.id === 'basalt' ? 9 : 8;
    g.fillRect(-11, -11, wl, 4); g.fillRect(-11, 7, wl, 4);
    g.fillRect(6, -11, wl, 4); g.fillRect(6, 7, wl, 4);
    // Outer (dark) shell, then the coloured body.
    g.fillStyle = spec.dark;
    g.save();
    g.translate(1.5, 0);
    bodyPath(g, spec);
    g.fill();
    g.restore();
    g.fillStyle = spec.color;
    bodyPath(g, spec);
    g.fill();
    // Nose stripe + cockpit.
    g.fillStyle = spec.accent;
    g.fillRect(8, -1.5, 8, 3);
    g.fillStyle = '#101418';
    g.beginPath();
    g.ellipse(-1, 0, 6, 4.5, 0, 0, Math.PI * 2);
    g.fill();
    // Rear wing (width differs per car).
    if (withWing !== false) {
      g.fillStyle = spec.dark;
      g.fillRect(-19, -10 * wing, 3, 20 * wing);
    }
  }

  function drawCar(g, car, isPlayer) {
    g.save();
    g.translate(car.x, car.y);
    g.rotate(car.angle);
    const spec = car.spec;
    // Slipstream shimmer behind a car that has one.
    if (car.slipstream) {
      g.fillStyle = 'rgba(0, 229, 255, 0.18)';
      g.beginPath();
      g.ellipse(-16, 0, 16, 12, 0, 0, Math.PI * 2);
      g.fill();
    }
    // Boost flame.
    if (car.boosting) {
      g.fillStyle = 'rgba(255, 170, 0, 0.9)';
      g.beginPath();
      g.moveTo(-17, -5); g.lineTo(-30 - Math.random() * 8, 0); g.lineTo(-17, 5); g.closePath();
      g.fill();
    }
    drawCarBody(g, spec, true);
    // Player marker.
    if (isPlayer) {
      g.strokeStyle = '#ffffff';
      g.lineWidth = 1.6;
      g.beginPath();
      g.ellipse(0, 0, 22, 14, 0, 0, Math.PI * 2);
      g.stroke();
    }
    g.restore();
    // Name tag above the car.
    g.font = 'bold 10px system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillStyle = isPlayer ? '#ffffff' : 'rgba(255,255,255,0.85)';
    g.fillText(isPlayer ? 'YOU' : car.name, car.x, car.y - 26);
  }

  function drawParticles(g, race) {
    for (const mark of race.skidMarks) {
      g.save();
      g.translate(mark.x, mark.y);
      g.rotate(mark.angle);
      g.fillStyle = `rgba(8, 8, 10, ${0.25 + 0.3 * (mark.life / 5)})`;
      g.fillRect(-7, -2.5, 14, 5);
      g.restore();
    }
    for (const p of race.particles) {
      const a = Math.max(0, p.life / p.max);
      if (p.kind === 'smoke') {
        g.fillStyle = `rgba(200, 200, 210, ${a * 0.4})`;
        g.beginPath(); g.arc(p.x, p.y, p.size * (1.6 - a * 0.6), 0, Math.PI * 2); g.fill();
      } else if (p.kind === 'dust') {
        g.fillStyle = `rgba(160, 130, 100, ${a * 0.55})`;
        g.beginPath(); g.arc(p.x, p.y, p.size, 0, Math.PI * 2); g.fill();
      } else {
        g.fillStyle = `rgba(255, ${Math.floor(140 + 100 * a)}, 20, ${a})`;
        g.beginPath(); g.arc(p.x, p.y, p.size * a + 1, 0, Math.PI * 2); g.fill();
      }
    }
    // Falling ash.
    g.fillStyle = 'rgba(220, 220, 225, 0.5)';
    for (const flake of race.ash) {
      g.fillRect(flake.x, flake.y, flake.s, flake.s);
    }
  }

  function bar(g, x, y, w, h, frac, color, bg) {
    g.fillStyle = bg;
    g.fillRect(x, y, w, h);
    g.fillStyle = color;
    g.fillRect(x, y, Math.max(0, Math.min(1, frac)) * w, h);
  }

  function drawHUD(g, race, api) {
    const player = race.player;
    const pos = api.playerPosition();
    // Top bar.
    g.fillStyle = 'rgba(10, 8, 10, 0.82)';
    g.fillRect(0, 0, VIEW.width, HUD_H);
    g.fillStyle = 'rgba(255, 90, 20, 0.9)';
    g.fillRect(0, HUD_H - 2, VIEW.width, 2);
    g.textAlign = 'left';
    g.fillStyle = '#ff5a1f';
    g.font = '900 22px system-ui, sans-serif';
    g.fillText('ASHFALL GP', 16, 28);
    g.fillStyle = 'rgba(255,255,255,0.65)';
    g.font = '11px system-ui, sans-serif';
    g.fillText('VOLCANIC RIDGE CIRCUIT', 16, 46);

    // Lap counter.
    g.textAlign = 'center';
    g.fillStyle = '#ffffff';
    g.font = '900 24px system-ui, sans-serif';
    const lapShown = Math.min(player.lap + 1, LAPS);
    g.fillText(`LAP ${lapShown}/${LAPS}`, 300, 30);
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.font = '11px system-ui, sans-serif';
    g.fillText(player.finished ? 'FINISHED' : `BEST ${api.lapTimeString(race.bestLap)}`, 300, 47);

    // Position.
    g.fillStyle = pos === 1 ? '#ffd23f' : '#ffffff';
    g.font = '900 30px system-ui, sans-serif';
    g.fillText(`P${pos}/8`, 470, 32);
    const ahead = race.positions[pos - 2];
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.font = '11px system-ui, sans-serif';
    if (pos > 1 && ahead) {
      const gap = gapTo(player, ahead);
      g.fillText(`GAP +${gap.toFixed(1)}s`, 470, 47);
    } else {
      g.fillText('LEADING', 470, 47);
    }

    // Race time.
    g.fillStyle = '#ffffff';
    g.font = '900 20px system-ui, sans-serif';
    g.fillText(fmtTime(race.raceTime), 620, 30);
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.font = '11px system-ui, sans-serif';
    g.fillText('RACE TIME', 620, 47);

    // Speed readout.
    g.textAlign = 'right';
    g.fillStyle = '#ffffff';
    g.font = '900 34px system-ui, sans-serif';
    g.fillText(String(api.speedKmh(player)), 1050, 34);
    g.font = '11px system-ui, sans-serif';
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.fillText('km/h', 1050, 50);

    // Boost meter.
    const bx = 1090;
    g.textAlign = 'left';
    g.fillStyle = 'rgba(255,255,255,0.65)';
    g.font = 'bold 11px system-ui, sans-serif';
    g.fillText(player.overheat > 0 ? 'OVERHEAT!' : player.boosting ? 'BOOST!' : 'BOOST [SHIFT]', bx, 18);
    bar(g, bx, 26, 150, 14, player.boost / RULES.boostMax, player.overheat > 0 ? '#e63946' : '#00e5ff', 'rgba(255,255,255,0.15)');
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.font = '11px system-ui, sans-serif';
    g.fillText(player.drifting ? 'DRIFTING — BOOST CHARGING' : player.slipstream ? 'SLIPSTREAM +SPEED' : player.offTrack ? 'OFF TRACK — SLOW' : 'ON THE ASPHALT', bx, 52);

    // Position tower (right edge, off the road).
    const tx = VIEW.width - 132;
    let ty = HUD_H + 14;
    g.textAlign = 'left';
    g.font = 'bold 11px system-ui, sans-serif';
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.fillText('STANDINGS', tx, ty);
    ty += 16;
    race.positions.forEach((car, i) => {
      const isP = car === player;
      g.fillStyle = isP ? 'rgba(255, 90, 31, 0.9)' : 'rgba(10, 8, 10, 0.72)';
      g.fillRect(tx - 6, ty - 11, 126, 17);
      g.fillStyle = car.spec.color;
      g.fillRect(tx - 6, ty - 11, 4, 17);
      g.fillStyle = '#ffffff';
      g.font = (isP ? '900 ' : 'bold ') + '12px system-ui, sans-serif';
      g.fillText(`${i + 1}  ${car.name}`, tx + 4, ty + 2);
      ty += 19;
    });

    // Centre message.
    if (race.messageTimer > 0 && race.message) {
      g.textAlign = 'center';
      g.font = '900 20px system-ui, sans-serif';
      g.fillStyle = 'rgba(0,0,0,0.55)';
      const w = g.measureText(race.message).width + 28;
      g.fillRect(VIEW.width / 2 - w / 2, 78, w, 30);
      g.fillStyle = '#ffd23f';
      g.fillText(race.message, VIEW.width / 2, 99);
    }
  }

  function gapTo(a, b) {
    // Time gap between two cars from their unwrapped track distance.
    const dist = Math.max(0, (b.totalDist ?? 0) - (a.totalDist ?? 0));
    const speed = Math.max(120, Math.abs(a.speed));
    return dist / speed;
  }

  function fmtTime(t) {
    const m = Math.floor(t / 60);
    const s = t - m * 60;
    return `${m}:${s.toFixed(1).padStart(4, '0')}`;
  }

  function drawTitle(g, race, api) {
    g.fillStyle = 'rgba(8, 5, 6, 0.78)';
    g.fillRect(0, 0, VIEW.width, VIEW.height);
    g.textAlign = 'center';
    g.fillStyle = '#ff5a1f';
    g.font = '900 64px system-ui, sans-serif';
    g.fillText('ASHFALL GP', VIEW.width / 2, 150);
    g.fillStyle = '#ffffff';
    g.font = '20px system-ui, sans-serif';
    g.fillText('8 cars. 5 laps. One volcano. Brake early, boost late.', VIEW.width / 2, 186);
    g.fillStyle = 'rgba(255,255,255,0.65)';
    g.font = '14px system-ui, sans-serif';
    g.fillText('WASD / arrows to drive · SHIFT or SPACE to boost · P pause · R restart · M mute', VIEW.width / 2, 214);

    // Car select cards.
    const cardW = 250;
    const gap = 30;
    const total = cardW * 3 + gap * 2;
    let x = (VIEW.width - total) / 2;
    const y = 250;
    CAR_ORDER.forEach((id) => {
      const spec = CARS[id];
      const selected = race.carId === id;
      g.fillStyle = selected ? 'rgba(255, 90, 31, 0.25)' : 'rgba(255,255,255,0.06)';
      g.strokeStyle = selected ? '#ff5a1f' : 'rgba(255,255,255,0.25)';
      g.lineWidth = selected ? 3 : 1;
      g.beginPath();
      g.roundRect(x, y, cardW, 190, 10);
      g.fill();
      g.stroke();
      // Car top view (static, facing right) — the same silhouette as in-race.
      g.save();
      g.translate(x + cardW / 2, y + 58);
      g.scale(1.6, 1.6);
      drawCarBody(g, spec, true);
      g.restore();
      g.fillStyle = '#ffffff';
      g.font = '900 20px system-ui, sans-serif';
      g.fillText(spec.name, x + cardW / 2, y + 128);
      g.fillStyle = spec.accent;
      g.font = 'bold 12px system-ui, sans-serif';
      g.fillText(spec.tag, x + cardW / 2, y + 148);
      g.fillStyle = 'rgba(255,255,255,0.7)';
      g.font = '12px system-ui, sans-serif';
      g.fillText(spec.blurb, x + cardW / 2, y + 170);
      x += cardW + gap;
    });
    // Stat bars under the cards (one row per stat, three columns).
    const stats = [
      ['TOP SPEED', (id) => CARS[id].maxSpeed / 405],
      ['GRIP', (id) => CARS[id].grip / 1.2],
      ['ACCEL', (id) => CARS[id].accel / 370],
    ];
    stats.forEach(([label, fn], si) => {
      const sy = 452 + si * 18;
      g.fillStyle = 'rgba(255,255,255,0.55)';
      g.font = 'bold 11px system-ui, sans-serif';
      g.textAlign = 'right';
      g.fillText(label, (VIEW.width - total) / 2 - 10, sy + 3);
      CAR_ORDER.forEach((id, ci) => {
        const bx = (VIEW.width - total) / 2 + ci * (cardW + gap);
        bar(g, bx, sy - 8, cardW, 9, fn(id), CARS[id].color, 'rgba(255,255,255,0.12)');
      });
    });

    g.fillStyle = '#ffd23f';
    g.font = '900 26px system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText('PRESS ENTER OR CLICK TO RACE', VIEW.width / 2, 570);
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.font = '13px system-ui, sans-serif';
    g.fillText('Click a car card (or press ← →) to choose your car. Start P8 — fight through the field.', VIEW.width / 2, 596);
    const best = race.bestLap;
    if (best !== null) {
      g.fillText(`Your best lap here: ${api.lapTimeString(best)}`, VIEW.width / 2, 622);
    }
    g.fillText('Slipstream rivals on the straight · boost pads after every corner · wind gusts push you wide', VIEW.width / 2, 648);
  }

  function drawCountdown(g, race) {
    const step = Math.min(3, Math.floor(race.countdown / 1.2));
    const cx = VIEW.width / 2;
    const cy = 300;
    g.fillStyle = 'rgba(8, 5, 6, 0.45)';
    g.fillRect(0, 0, VIEW.width, VIEW.height);
    g.textAlign = 'center';
    g.fillStyle = '#ffffff';
    g.font = '900 30px system-ui, sans-serif';
    g.fillText('LIGHTS OUT IN', cx, cy - 90);
    for (let i = 0; i < 3; i += 1) {
      const lit = i <= step;
      g.fillStyle = lit ? '#ff2e2e' : 'rgba(255,255,255,0.18)';
      g.beginPath();
      g.arc(cx - 90 + i * 90, cy - 20, 34, 0, Math.PI * 2);
      g.fill();
      if (lit) {
        g.fillStyle = 'rgba(255, 46, 46, 0.35)';
        g.beginPath();
        g.arc(cx - 90 + i * 90, cy - 20, 44, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.fillStyle = '#ffd23f';
    g.font = '900 44px system-ui, sans-serif';
    g.fillText(step < 3 ? String(3 - step) : 'GO!', cx, cy + 90);
  }

  function drawResults(g, race, api) {
    const r = race.results;
    g.fillStyle = 'rgba(8, 5, 6, 0.82)';
    g.fillRect(0, 0, VIEW.width, VIEW.height);
    g.textAlign = 'center';
    const rank = r.playerPos;
    const letter = rank === 1 ? 'S' : rank <= 3 ? 'A' : rank <= 5 ? 'B' : 'C';
    g.fillStyle = rank === 1 ? '#ffd23f' : '#ffffff';
    g.font = '900 56px system-ui, sans-serif';
    g.fillText(rank === 1 ? 'YOU WIN THE VOLCANO!' : `P${rank} — RACE COMPLETE`, VIEW.width / 2, 130);
    g.fillStyle = '#ff5a1f';
    g.font = '900 30px system-ui, sans-serif';
    g.fillText(`RANK ${letter}   ·   TOTAL ${fmtTime(r.totalTime)}   ·   BEST LAP ${api.lapTimeString(r.bestLap)}`, VIEW.width / 2, 172);

    // Standings table.
    const x0 = VIEW.width / 2 - 260;
    let y = 220;
    g.font = 'bold 16px system-ui, sans-serif';
    r.standings.forEach((car, i) => {
      const isP = car === race.player;
      g.fillStyle = isP ? 'rgba(255, 90, 31, 0.28)' : 'rgba(255,255,255,0.05)';
      g.fillRect(x0, y - 20, 520, 30);
      g.fillStyle = car.spec.color;
      g.fillRect(x0, y - 20, 6, 30);
      g.fillStyle = '#ffffff';
      g.textAlign = 'left';
      g.fillText(`${i + 1}.  ${car.name}`, x0 + 18, y + 2);
      g.textAlign = 'right';
      const t = i === 0 ? fmtTime(car.finishTime) : `+${(car.finishTime - r.standings[0].finishTime).toFixed(1)}s`;
      g.fillText(t, x0 + 500, y + 2);
      y += 34;
    });

    // Lap times.
    g.textAlign = 'center';
    g.fillStyle = 'rgba(255,255,255,0.75)';
    g.font = '15px system-ui, sans-serif';
    g.fillText(`Your laps: ${r.lapTimes.map((t) => api.lapTimeString(t)).join('  ·  ')}`, VIEW.width / 2, y + 22);
    g.fillStyle = '#ffd23f';
    g.font = '900 22px system-ui, sans-serif';
    g.fillText('PRESS R TO RACE AGAIN · ENTER FOR CAR SELECT', VIEW.width / 2, y + 62);
  }

  function drawPaused(g) {
    g.fillStyle = 'rgba(8, 5, 6, 0.6)';
    g.fillRect(0, 0, VIEW.width, VIEW.height);
    g.textAlign = 'center';
    g.fillStyle = '#ffffff';
    g.font = '900 44px system-ui, sans-serif';
    g.fillText('PAUSED', VIEW.width / 2, 380);
    g.font = '16px system-ui, sans-serif';
    g.fillStyle = 'rgba(255,255,255,0.7)';
    g.fillText('P / Enter to resume · R to restart · M to mute', VIEW.width / 2, 414);
  }

  return {
    draw(race, screen, api) {
      ctx.save();
      ctx.clearRect(0, 0, VIEW.width, VIEW.height);
      // Screen shake on scrapes.
      if (race.shake > 0.05) {
        const s = race.shake * 7;
        ctx.translate((Math.random() - 0.5) * s, (Math.random() - 0.5) * s);
      }
      ctx.drawImage(bg, 0, 0);
      drawTrack(ctx, race);
      drawParticles(ctx, race);
      // Cars: draw the player last so it sits on top in a pack.
      const ordered = [...race.cars].sort((a, b) => (a === race.player ? 1 : 0) - (b === race.player ? 1 : 0));
      for (const car of ordered) drawCar(ctx, car, car === race.player);
      if (screen === SCREEN_RACE || screen === SCREEN_PAUSED || screen === SCREEN_COUNTDOWN) drawHUD(ctx, race, api);
      if (screen === SCREEN_TITLE) drawTitle(ctx, race, api);
      if (screen === SCREEN_COUNTDOWN) drawCountdown(ctx, race);
      if (screen === SCREEN_RESULTS) drawResults(ctx, race, api);
      if (screen === SCREEN_PAUSED) drawPaused(ctx);
      ctx.restore();
    },
  };
}
