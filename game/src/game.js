// Race state: the world that the renderer paints and the loop steps.
// Screens: title (car select) -> countdown (start lights) -> race -> results.
// Owns laps, positions, sector/best times, boost pads, slipstream, weather
// (falling ash + wind gusts) and every particle (skid marks, smoke, embers).
import { BOOST_PADS, CARS, CAR_ORDER, LAPS, RIVALS, RULES, TRACK_WIDTH, VIEW } from './config.js';
import { createRandom } from './random.js';
import { collideCars, createCar, stepCar } from './physics.js';
import { autopilot, driveAI, inSlipstream } from './ai.js';
import { nearest, pointAt, startProgress, TRACK_LENGTH } from './track.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_COUNTDOWN = 'countdown';
export const SCREEN_RACE = 'race';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_RESULTS = 'results';

const COUNTDOWN_TOTAL = 3.6; // 3 red lights, then green (GO)

export function createGame(random) {
  const game = {
    random,
    screen: SCREEN_TITLE,
    carId: 'cinder',
    cars: [],
    player: null,
    raceTime: 0,
    countdown: 0,
    countdownStep: -1,
    lapTimes: [], // player's lap times in seconds
    sectorTimes: [],
    bestLap: null,
    lastLapStart: 0,
    positions: [], // cars sorted by (lap, progress)
    results: null, // final standings once the player finishes
    finishedCount: 0,
    particles: [],
    skidMarks: [],
    ash: [],
    wind: { strength: 0, dir: 0, timer: 6, gust: false },
    padFlash: new Map(), // pad index -> flash timer
    padHit: new Set(), // pads already collected this lap (per car handled by progress)
    message: '',
    messageTimer: 0,
    shake: 0,
    muted: false,
    startAt: startProgress(),
    countdownBeeped: -1,
  };

  // Falling ash, seeded once: 140 flakes drifting down with the wind.
  for (let i = 0; i < 140; i += 1) {
    game.ash.push({
      x: random.range(0, VIEW.width), y: random.range(0, VIEW.height),
      s: random.range(0.6, 2.2), v: random.range(14, 42), sway: random.range(0.4, 1.4),
      phase: random.range(0, Math.PI * 2),
    });
  }

  function gridSpot(index) {
    // 2-wide grid behind the start line, player at the back (P8) — the climb
    // through the field is the race.
    const row = Math.floor(index / 2);
    const col = index % 2;
    const t = (game.startAt * TRACK_LENGTH - 26 - row * 34) / TRACK_LENGTH;
    const p = pointAt(((t % 1) + 1) % 1);
    const side = col === 0 ? -15 : 15;
    return {
      x: p.x - p.ty * side,
      y: p.y + p.tx * side,
      angle: Math.atan2(p.ty, p.tx),
    };
  }

  function resetRace() {
    game.cars = [];
    game.raceTime = 0;
    game.lapTimes = [];
    game.sectorTimes = [];
    game.bestLap = null;
    game.results = null;
    game.finishedCount = 0;
    game.particles = [];
    game.skidMarks = [];
    game.padFlash.clear();
    game.message = '';
    game.messageTimer = 0;
    game.shake = 0;
    game.recoveries = 0; // stuck-recovery watchdog activations this race

    // Grid order: rivals shuffled by seed, player always last (P8).
    const order = [...RIVALS];
    for (let i = order.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random.next() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const grid = [];
    for (const rival of order) grid.push({ kind: 'ai', rival, spec: CARS[rival.car] });
    grid.push({ kind: 'player', rival: null, spec: CARS[game.carId] });
    grid.forEach((slot, index) => {
      const spot = gridSpot(index);
      const car = createCar(slot.spec, spot.x, spot.y, spot.angle);
      car.kind = slot.kind;
      car.rival = slot.rival;
      car.name = slot.kind === 'player' ? 'YOU' : slot.rival.name;
      car.grid = index + 1;
      car.lap = 0;
      car.progress = game.startAt;
      car.passedHalf = false;
      car.lastPad = -1;
      // Unwrapped distance along the track, for exact lap counting at the
      // visible finish line (not at the spline's wrap point).
      car.totalDist = car.progress * TRACK_LENGTH;
      car.startDist = game.startAt * TRACK_LENGTH;
      car.lapsDone = 0;
      car.prevProgress = car.progress;
      car.ghost = 0; // collision immunity timer (after a stuck recovery)
      car.stuckWindow = 0; // time since the last stuck check
      car.stuckDist = car.totalDist; // distance at the last stuck check
      game.cars.push(car);
      if (slot.kind === 'player') game.player = car;
    });
    game.lastLapStart = 0;
    updatePositions();
  }

  function updatePositions() {
    game.positions = [...game.cars].sort((a, b) => {
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.lap !== b.lap) return b.lap - a.lap;
      let gap = b.progress - a.progress;
      if (gap > 0.5) gap -= 1;
      if (gap < -0.5) gap += 1;
      return gap;
    });
  }

  function playerPosition() {
    return game.positions.indexOf(game.player) + 1;
  }

  function lapTimeString(t) {
    if (t === null || t === undefined) return '--:--.---';
    const m = Math.floor(t / 60);
    const s = t - m * 60;
    return `${m}:${s.toFixed(3).padStart(6, '0')}`;
  }

  function speedKmh(car) {
    return Math.round(Math.abs(car.speed) * 0.62);
  }

  function showMessage(text, seconds = 2) {
    game.message = text;
    game.messageTimer = seconds;
  }

  function addParticles(car, dt) {
    // Skid marks + smoke when sliding; dust off-track; boost flames.
    if (Math.abs(car.lateral) > 60 && Math.abs(car.speed) > 120) {
      const rear = 10;
      const bx = car.x - Math.cos(car.angle) * rear;
      const by = car.y - Math.sin(car.angle) * rear;
      game.skidMarks.push({ x: bx, y: by, angle: car.angle, life: 5, strong: Math.abs(car.lateral) > 110 });
      if (game.skidMarks.length > 420) game.skidMarks.splice(0, game.skidMarks.length - 420);
      if (random.next() < 0.5) {
        game.particles.push({ kind: 'smoke', x: bx, y: by, vx: -car.vx * 0.1, vy: -car.vy * 0.1, life: 0.7, max: 0.7, size: 5 + random.next() * 5 });
      }
    }
    if (car.offTrack && Math.abs(car.speed) > 80 && random.next() < 0.4) {
      game.particles.push({ kind: 'dust', x: car.x, y: car.y, vx: random.range(-20, 20), vy: random.range(-20, 20), life: 0.5, max: 0.5, size: 4 + random.next() * 4 });
    }
    if (car.boosting) {
      const bx = car.x - Math.cos(car.angle) * 14;
      const by = car.y - Math.sin(car.angle) * 14;
      game.particles.push({ kind: 'flame', x: bx, y: by, vx: -Math.cos(car.angle) * 120 + random.range(-15, 15), vy: -Math.sin(car.angle) * 120 + random.range(-15, 15), life: 0.28, max: 0.28, size: 4 + random.next() * 3 });
    }
  }

  function stepWeather(dt) {
    // Wind gusts: every 6–11 s a gust pushes every car sideways a little and
    // bends the ash sideways. The HUD warns when one is coming.
    game.wind.timer -= dt;
    if (game.wind.timer <= 0) {
      game.wind.gust = !game.wind.gust;
      if (game.wind.gust) {
        game.wind.strength = random.range(26, 55) * (random.next() < 0.5 ? -1 : 1);
        game.wind.dir = random.range(0, Math.PI * 2);
        game.wind.timer = random.range(2.5, 4);
        showMessage('WIND GUST — HOLD YOUR LINE', 2.2);
      } else {
        game.wind.strength = 0;
        game.wind.timer = random.range(6, 11);
      }
    }
    for (const flake of game.ash) {
      flake.y += flake.v * dt;
      flake.x += (Math.sin(game.raceTime * flake.sway + flake.phase) * 12 + game.wind.strength * 0.7) * dt;
      if (flake.y > VIEW.height + 4) { flake.y = -4; flake.x = random.range(0, VIEW.width); }
      if (flake.x < -4) flake.x = VIEW.width + 4;
      if (flake.x > VIEW.width + 4) flake.x = -4;
    }
  }

  function stepParticles(dt) {
    for (let i = game.particles.length - 1; i >= 0; i -= 1) {
      const p = game.particles[i];
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.life <= 0) game.particles.splice(i, 1);
    }
    for (let i = game.skidMarks.length - 1; i >= 0; i -= 1) {
      game.skidMarks[i].life -= dt;
      if (game.skidMarks[i].life <= 0) game.skidMarks.splice(i, 1);
    }
    for (const [key, value] of game.padFlash) {
      if (value <= 0) game.padFlash.delete(key);
      else game.padFlash.set(key, value - dt);
    }
  }

  function checkLap(car) {
    // Unwrap progress into a continuous distance, then count a lap only when
    // the car has travelled a full lap PAST the visible finish line — and only
    // after passing the halfway checkpoint, so reversing across the line
    // cannot farm laps.
    let d = car.progress - car.prevProgress;
    if (d < -0.5) d += 1;
    if (d > 0.5) d -= 1;
    car.totalDist += d * TRACK_LENGTH;
    car.prevProgress = car.progress;
    const rel = car.totalDist - car.startDist;
    if (rel < 0) return;
    if (!car.passedHalf && (rel % TRACK_LENGTH) > TRACK_LENGTH * RULES.lapCheckpoint) car.passedHalf = true;
    const lapsDone = Math.floor(rel / TRACK_LENGTH);
    if (lapsDone > car.lapsDone && car.passedHalf) {
      car.lapsDone = lapsDone;
      car.lap = lapsDone;
      car.passedHalf = false;
      if (car.kind === 'player') {
        const lapTime = game.raceTime - game.lastLapStart;
        game.lastLapStart = game.raceTime;
        if (car.lap <= LAPS) {
          game.lapTimes.push(lapTime);
          if (game.bestLap === null || lapTime < game.bestLap) game.bestLap = lapTime;
          if (car.lap < LAPS) showMessage(`LAP ${car.lap + 1}/${LAPS} — ${lapTimeString(lapTime)}`, 2.4);
        }
        if (car.lap >= LAPS && !car.finished) {
          car.finished = true;
          car.finishTime = game.raceTime;
          game.finishedCount += 1;
        }
      } else if (car.lap >= LAPS && !car.finished) {
        car.finished = true;
        car.finishTime = game.raceTime;
        game.finishedCount += 1;
      }
    }
  }

  /**
   * Stuck-recovery watchdog: an AI that tries to accelerate yet makes less
   * than ~70 px of forward track progress over 1.2 s is trapped or crawling
   * (usually a hairpin pile-up — normal cornering never drops below ~150 px/s,
   * so ~180 px per window). Recenter it on its CURRENT track progress,
   * aligned to the tangent, with a modest restart speed and 0.5 s of
   * collision immunity. Lap/checkpoint state is untouched and no progress is
   * awarded.
   */
  function stuckRecovery(car, dt) {
    if (car.ghost > 0) car.ghost -= dt;
    if (car.kind !== 'ai' || car.finished) return;
    car.stuckWindow += dt;
    if (car.stuckWindow < 1.2) return;
    const moved = car.totalDist - car.stuckDist;
    car.stuckWindow = 0;
    car.stuckDist = car.totalDist;
    if (moved >= 70) return;
    const spot = pointAt(car.progress);
    car.x = spot.x;
    car.y = spot.y;
    car.angle = Math.atan2(spot.ty, spot.tx);
    car.vx = spot.tx * 120;
    car.vy = spot.ty * 120;
    car.speed = 120;
    car.ghost = 0.5;
    game.recoveries += 1;
  }

  function stepRace(dt, input, audio) {
    game.raceTime += dt;
    stepWeather(dt);
    if (game.messageTimer > 0) game.messageTimer -= dt;
    game.shake = Math.max(0, game.shake - dt * 2.2);

    const player = game.player;
    const leader = game.positions[0] ?? player;

    // Slipstream: check each car against the car directly ahead of it.
    for (const car of game.cars) {
      car.slipstream = false;
      for (const other of game.cars) {
        if (other !== car && inSlipstream(car, other)) { car.slipstream = true; break; }
      }
      if (car.slipstream && car.kind === 'player') car.boost = Math.min(RULES.boostMax, car.boost + RULES.slipstreamGain * dt);
    }

    // Player input.
    const pInput = {
      steer: input.steer(),
      throttle: input.throttle(),
      brake: input.brake(),
      boost: input.boost(),
    };
    if (pInput.boost && !player.boosting && player.boost > 5 && player.overheat <= 0) audio.boostWhoosh();

    // Step every car.
    for (const car of game.cars) {
      if (car.finished) {
        // Finished cars cruise slowly to a stop off the racing line.
        stepCar(car, { steer: 0, throttle: 0.25, brake: false, boost: false }, 1, dt);
        continue;
      }
      let out;
      let band = 1;
      if (car.kind === 'player') {
        out = pInput;
      } else {
        out = driveAI(car, car.rival, game.cars, leader, dt);
        band = out.band;
      }
      stepCar(car, out, band, dt);
      // Drifting at speed charges the boost meter: sliding is a skill that
      // pays, not just a loss of grip. (Player only; the HUD shows it.)
      car.drifting = false;
      if (car.kind === 'player' && Math.abs(car.lateral) > 90 && Math.abs(car.speed) > 150) {
        car.boost = Math.min(RULES.boostMax, car.boost + RULES.driftCharge * dt);
        car.drifting = true;
      }
      // Wind gust pushes every car a touch sideways.
      if (game.wind.gust) {
        car.x += Math.cos(game.wind.dir) * game.wind.strength * dt * 0.35;
        car.y += Math.sin(game.wind.dir) * game.wind.strength * dt * 0.35;
      }
      // Boost pads: crossing one tops the meter up and flashes the pad.
      for (let i = 0; i < BOOST_PADS.length; i += 1) {
        const pad = BOOST_PADS[i];
        let gap = car.progress - pad.t;
        if (gap > 0.5) gap -= 1;
        if (gap < -0.5) gap += 1;
        if (Math.abs(gap) * TRACK_LENGTH < 16 && car.lastPad !== i) {
          car.lastPad = i;
          car.boost = Math.min(RULES.boostMax, car.boost + RULES.boostPadGain);
          game.padFlash.set(i, 0.6);
          if (car.kind === 'player') showMessage(`BOOST PAD +${RULES.boostPadGain}`, 1.2);
        }
      }
      if (car.scrape > 0.4 && car.kind === 'player') game.shake = Math.max(game.shake, car.scrape * 0.5);
      addParticles(car, dt);
      checkLap(car);
      stuckRecovery(car, dt);
    }

    // Car-to-car collisions (a recovering car is briefly ghosted).
    for (let i = 0; i < game.cars.length; i += 1) {
      for (let j = i + 1; j < game.cars.length; j += 1) {
        if (game.cars[i].ghost > 0 || game.cars[j].ghost > 0) continue;
        collideCars(game.cars[i], game.cars[j]);
      }
    }

    updatePositions();

    // Audio follows the player.
    audio.engine(player.speed, player.lateral, player.boosting, true);

    // The player finishing ends the race: AI keep their finish times, the
    // results screen shows the full standings.
    if (player.finished && !game.results) {
      // Let the remaining AI finish (cap: they get their time + gap).
      for (const car of game.cars) {
        if (!car.finished) { car.finished = true; car.finishTime = game.raceTime + 2 + (game.positions.indexOf(car) * 1.3); }
      }
      updatePositions();
      game.results = {
        standings: [...game.positions],
        playerPos: playerPosition(),
        totalTime: player.finishTime,
        bestLap: game.bestLap,
        lapTimes: [...game.lapTimes],
      };
      game.screen = SCREEN_RESULTS;
      audio.finishFanfare();
      audio.engine(0, 0, false, false);
    }
  }

  function stepCountdown(dt, audio) {
    game.countdown += dt;
    const step = Math.floor(game.countdown / 1.2);
    if (step !== game.countdownStep) {
      game.countdownStep = step;
      if (step < 3) audio.countBeep(false);
      else audio.countBeep(true);
    }
    // Cars hold on the grid, engines revving; the world stays still.
    audio.engine(30 + game.countdown * 40, 0, false, true);
    if (game.countdown >= COUNTDOWN_TOTAL) {
      game.screen = SCREEN_RACE;
      game.lastLapStart = 0;
      showMessage(`GO! — ${LAPS} LAPS, HOLD YOUR LINE`, 2);
    }
  }

  function stepTitle(dt) {
    // Attract mode: the grid sits still, ash falls, the volcano glows.
    stepWeather(dt);
    game.raceTime += dt;
  }

  return {
    game,
    resetRace,
    playerPosition,
    lapTimeString,
    speedKmh,
    showMessage,
    step(dt, input, audio) {
      if (game.screen === SCREEN_RACE) stepRace(dt, input, audio);
      else if (game.screen === SCREEN_COUNTDOWN) stepCountdown(dt, audio);
      else if (game.screen === SCREEN_TITLE) stepTitle(dt);
      stepParticles(dt);
    },
    startCountdown() {
      resetRace();
      game.screen = SCREEN_COUNTDOWN;
      game.countdown = 0;
      game.countdownStep = -1;
    },
    toTitle() {
      game.screen = SCREEN_TITLE;
      resetRace();
    },
    selectCar(id) {
      if (CAR_ORDER.includes(id)) {
        game.carId = id;
        resetRace();
      }
    },
    cycleCar(dir) {
      const i = CAR_ORDER.indexOf(game.carId);
      const next = CAR_ORDER[(i + dir + CAR_ORDER.length) % CAR_ORDER.length];
      game.carId = next;
      resetRace();
    },
  };
}
