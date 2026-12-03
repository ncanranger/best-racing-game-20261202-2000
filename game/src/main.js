// Boot and the one loop: input is read every frame, the race advances in fixed
// 1/60 s steps (several in a slow frame, none in a fast one), and the renderer
// paints what is there. Screens: title (car select) -> countdown -> race ->
// results, plus pause.
//
// ?seed=N fixes the world. ?shot=start|play|drift|countdown|end (with &seed=N) stages
// that scene instead of running the loop, paints it twice and sets
// window.__shotReady for a screenshot.
import { BEST_KEY, CARS, CAR_ORDER, STEP } from './config.js';
import { createRandom } from './random.js';
import { createGame, SCREEN_COUNTDOWN, SCREEN_PAUSED, SCREEN_RACE, SCREEN_RESULTS, SCREEN_TITLE } from './game.js';
import { ACTION_CONFIRM, ACTION_MUTE, ACTION_PAUSE, ACTION_RESTART, createInput } from './input.js';
import { createAudio } from './audio.js';
import { createRenderer } from './render.js';
import { stageShot } from './shots.js';

const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const api = createGame(createRandom(seed));
const game = api.game;
const renderer = createRenderer(canvas);
const audio = createAudio();

// Save the player's best lap across visits (best-effort: private windows refuse).
function readBest() {
  try {
    const raw = window.localStorage.getItem(BEST_KEY);
    const value = raw === null ? null : Number.parseFloat(raw);
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}
function saveBest(value) {
  try { window.localStorage.setItem(BEST_KEY, String(value)); } catch { /* storage off */ }
}
game.bestLap = readBest();

const ui = {
  playerPosition: () => api.playerPosition(),
  lapTimeString: (t) => api.lapTimeString(t),
  speedKmh: (car) => api.speedKmh(car),
};

function runShot(name) {
  const scene = stageShot(name, api);
  let painted = 0;
  function paint() {
    renderer.draw(game, scene.screen, ui);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  api.toTitle();
  screen = SCREEN_TITLE;
  let accumulator = 0;
  let last = performance.now();
  let savedBest = game.bestLap;

  function announce(message) { status.textContent = message; }

  // Title-screen car select: click a card, or Left/Right to cycle.
  function titleClick(click) {
    if (!click) return false;
    const cardW = 250;
    const gap = 30;
    const total = cardW * 3 + gap * 2;
    const x0 = (canvas.width - total) / 2;
    const y0 = 250;
    if (click.y >= y0 && click.y <= y0 + 190) {
      for (let i = 0; i < 3; i += 1) {
        const x = x0 + i * (cardW + gap);
        if (click.x >= x && click.x <= x + cardW) {
          api.selectCar(CAR_ORDER[i]);
          announce(`${CARS[CAR_ORDER[i]].name} selected.`);
          return true;
        }
      }
    }
    return false;
  }

  function startRace() {
    audio.unlock();
    api.startCountdown();
    screen = SCREEN_COUNTDOWN;
    announce('Lights out soon. Get ready.');
  }

  function endRaceCleanup() {
    if (game.bestLap !== null && (savedBest === null || game.bestLap < savedBest)) {
      savedBest = game.bestLap;
      saveBest(savedBest);
    }
  }

  function handleActions() {
    const actions = input.takeActions();
    if (actions & ACTION_MUTE) {
      const muted = audio.toggleMute();
      announce(muted ? 'Muted.' : 'Sound on.');
    }
    if (actions & ACTION_RESTART && (screen === SCREEN_RACE || screen === SCREEN_RESULTS || screen === SCREEN_PAUSED)) {
      startRace();
      return;
    }
    const click = input.takeClick();
    if (screen === SCREEN_TITLE) {
      const c = input.takeCycle();
      if (c !== 0) api.cycleCar(c);
      if (click && !titleClick(click)) startRace();
      else if (actions & ACTION_CONFIRM) startRace();
    } else if (screen === SCREEN_RESULTS) {
      if (click || (actions & ACTION_CONFIRM)) {
        api.toTitle();
        screen = SCREEN_TITLE;
        announce('Choose your car.');
      }
    } else if (screen === SCREEN_RACE) {
      if (actions & ACTION_PAUSE) {
        screen = SCREEN_PAUSED;
        announce('Paused.');
      }
    } else if (screen === SCREEN_PAUSED) {
      if (actions & (ACTION_PAUSE | ACTION_CONFIRM) || click) {
        screen = SCREEN_RACE;
        announce('Racing.');
      }
    } else if (screen === SCREEN_COUNTDOWN) {
      if (actions & ACTION_PAUSE) {
        screen = SCREEN_PAUSED;
        announce('Paused.');
      }
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    // Countdown and race advance in fixed steps; title/results are static
    // except for the falling ash (stepped in game.js).
    if (screen === SCREEN_TITLE || screen === SCREEN_COUNTDOWN || screen === SCREEN_RACE) {
      while (accumulator >= STEP && (screen === SCREEN_TITLE || screen === SCREEN_COUNTDOWN || screen === SCREEN_RACE)) {
        api.step(STEP, input, audio);
        if (game.screen === SCREEN_RESULTS) screen = SCREEN_RESULTS;
        else if (game.screen === SCREEN_RACE && screen === SCREEN_COUNTDOWN) screen = SCREEN_RACE;
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    if (screen === SCREEN_RESULTS) endRaceCleanup();
    renderer.draw(game, screen, ui);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_RACE) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  announce('Ashfall GP. Choose a car, then press Enter or click to race.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
