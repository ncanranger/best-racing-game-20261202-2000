// Screenshot scenes behind ?shot=start|play|drift|countdown|end. Each one plays the real
// rules forward from a fresh race for a fixed number of steps, with the
// player's car driven by the autopilot, so the frame is what a real race looks
// like and the same seed always gives the same frame.
import { STEP } from './config.js';
import { autopilot } from './ai.js';
import { SCREEN_COUNTDOWN, SCREEN_RACE, SCREEN_RESULTS, SCREEN_TITLE } from './game.js';

const START_SECONDS = 2.5; // grid, lights about to go out
const PLAY_SECONDS = 19; // lap 2 of 5, fast top straight / S-curve, pack near
const DRIFT_SECONDS = 30; // lap 3, hairpin, cars sliding
const END_SECONDS = 600; // race to the finish, then the results screen

/**
 * Stage `name` on the game and return the screen to draw. The game object
 * passed in is the live race controller (its `game` field holds the state).
 */
export function stageShot(name, api) {
  const g = api.game;
  if (name === 'countdown') {
    // The launch: grid formed, all three red lights on, "1" showing.
    api.startCountdown();
    g.screen = SCREEN_COUNTDOWN;
    g.countdown = 3.3;
    g.countdownStep = 2;
    return { screen: SCREEN_COUNTDOWN };
  }
  if (name === 'play' || name === 'drift' || name === 'end') {
    api.startCountdown();
    // Skip the countdown: jump straight into the race.
    g.screen = SCREEN_RACE;
    g.countdown = 0;
    g.lastLapStart = 0;
    const limit = name === 'end' ? END_SECONDS : name === 'drift' ? DRIFT_SECONDS : PLAY_SECONDS;
    for (let i = 0; i < limit / STEP; i += 1) {
      if (g.screen === SCREEN_RESULTS) break;
      // Autopilot steers the player's car; AI drive themselves.
      const p = g.player;
      const out = autopilot(p, g.cars);
      const fakeInput = {
        steer: () => out.steer,
        throttle: () => out.throttle,
        brake: () => out.brake,
        boost: () => out.boost,
      };
      api.step(STEP, fakeInput, { engine() {}, boostWhoosh() {}, countBeep() {}, lapChime() {}, finishFanfare() {} });
    }
    if (name === 'end' && g.screen !== SCREEN_RESULTS) {
      // Force the results screen: mark the player finished first.
      g.player.finished = true;
      g.player.finishTime = g.raceTime;
      for (const car of g.cars) {
        if (!car.finished) { car.finished = true; car.finishTime = g.raceTime + 1 + g.positions.indexOf(car) * 1.2; }
      }
      g.positions = [...g.cars].sort((a, b) => a.finishTime - b.finishTime);
      g.results = {
        standings: [...g.positions],
        playerPos: g.positions.indexOf(g.player) + 1,
        totalTime: g.player.finishTime,
        bestLap: g.bestLap,
        lapTimes: [...g.lapTimes],
      };
      g.screen = SCREEN_RESULTS;
    }
    return { screen: g.screen };
  }
  // start: title screen with the grid formed behind it.
  api.toTitle();
  for (let i = 0; i < START_SECONDS / STEP; i += 1) {
    api.step(STEP, { steer: () => 0, throttle: () => 0, brake: () => false, boost: () => false }, { engine() {}, boostWhoosh() {}, countBeep() {}, lapChime() {}, finishFanfare() {} });
  }
  return { screen: SCREEN_TITLE };
}
