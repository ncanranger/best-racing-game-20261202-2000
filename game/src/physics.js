// Car physics: velocity-based arcade model. The car has a heading and a velocity
// vector; grip damps the sideways (lateral) part of the velocity every step, so a
// low-grip car keeps sliding (drift) while a high-grip car sticks. Off-track,
// boost and slipstream all feed in here through the same step function.
import { RULES } from './config.js';
import { clampToTrack, nearest } from './track.js';

export function createCar(carSpec, x, y, angle) {
  return {
    spec: carSpec,
    x, y, angle,
    vx: 0, vy: 0,
    speed: 0, // forward speed along the heading
    lateral: 0, // sideways slide speed (drifting shows when |lateral| is big)
    steer: 0,
    throttle: 0,
    braking: false,
    boosting: false,
    boost: 100,
    overheat: 0, // lockout timer after the meter empties mid-boost
    offTrack: false,
    slipstream: false,
    progress: 0,
    lap: 0,
    lapStart: 0,
    finished: false,
    finishTime: 0,
    scrape: 0, // 0..1 scrape intensity (edge rub) for shake + sound
  };
}

function wrapAngle(a) {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

/**
 * Advance one car one fixed step. input: { steer -1..1, throttle 0..1, brake bool,
 * boost bool }. band: rubber-band multiplier for AI (1 = neutral). dt in seconds.
 * Returns nothing; mutates the car.
 */
export function stepCar(car, input, band, dt) {
  const spec = car.spec;
  const near = nearest(car.x, car.y);
  car.progress = near.progress;
  car.offTrack = near.dist > 34; // HALF_WIDTH (34) — on the asphalt or not

  const gripMul = car.offTrack ? RULES.offTrackGrip : 1;
  const topMul = car.offTrack ? RULES.offTrackTop : 1;
  const accelMul = car.offTrack ? RULES.offTrackAccel : 1;

  // Boost: drains the meter; emptying it mid-boost overheats and locks boost out.
  let wantBoost = input.boost && car.overheat <= 0 && car.boost > 0 && car.speed > 60;
  if (wantBoost) {
    car.boost -= RULES.boostDrain * dt;
    if (car.boost <= 0) {
      car.boost = 0;
      car.overheat = RULES.overheatLockout;
      wantBoost = false;
    }
  }
  if (car.overheat > 0) car.overheat -= dt;
  car.boosting = wantBoost;

  const topSpeed = (spec.maxSpeed + (wantBoost ? RULES.boostTop : 0) + (car.slipstream ? RULES.slipstreamTop : 0)) * topMul * band;
  const accel = (spec.accel + (wantBoost ? RULES.boostAccel : 0)) * accelMul * band;

  // Steering: sharper at low speed, and it bites less the faster you go —
  // so corners reward braking early instead of throwing the car around.
  const speedFactor = Math.min(1, Math.abs(car.speed) / 140);
  const steerAuthority = 1 - 0.55 * Math.min(1, Math.abs(car.speed) / topSpeed);
  const targetSteer = input.steer * steerAuthority;
  car.steer += (targetSteer - car.steer) * Math.min(1, dt * 10);
  const direction = car.speed >= 0 ? 1 : -1;
  car.angle += car.steer * spec.turn * speedFactor * direction * dt * (car.offTrack ? 0.8 : 1);

  // Engine / brake along the heading.
  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  if (input.throttle > 0) {
    car.vx += fx * accel * input.throttle * dt;
    car.vy += fy * accel * input.throttle * dt;
  }
  if (input.brake) {
    const forward = car.vx * fx + car.vy * fy;
    const cut = Math.min(Math.abs(forward), spec.brake * dt);
    car.vx -= fx * Math.sign(forward) * cut;
    car.vy -= fy * Math.sign(forward) * cut;
    car.braking = true;
  } else {
    car.braking = false;
  }

  // Split velocity into forward + lateral; grip eats the lateral part.
  let forward = car.vx * fx + car.vy * fy;
  let lateral = -car.vx * fy + car.vy * fx;
  const grip = spec.grip * gripMul;
  const lateralKeep = Math.exp(-(3.2 + grip * 4.5) * dt * (1 - spec.drift * 0.55));
  lateral *= lateralKeep;
  car.lateral = lateral;

  // Drag + top-speed cap (soft: the car fights the cap instead of hitting a wall).
  forward -= forward * 0.12 * dt;
  if (forward > topSpeed) forward = topSpeed + (forward - topSpeed) * Math.exp(-6 * dt);
  if (forward < -70) forward = -70;
  car.speed = forward;

  car.vx = fx * forward - fy * lateral;
  car.vy = fy * forward + fx * lateral;
  car.x += car.vx * dt;
  car.y += car.vy * dt;

  // Soft track edge: the car may run wide onto the runoff, but the basalt wall
  // pushes it back and scrubs speed — a scrape you can see and feel.
  const clamped = clampToTrack(car.x, car.y, 14);
  if (clamped.over > 0) {
    car.x = clamped.x;
    car.y = clamped.y;
    const push = Math.min(1, clamped.over / 30);
    car.vx *= 1 - 0.35 * push;
    car.vy *= 1 - 0.35 * push;
    car.scrape = Math.min(1, car.scrape + push * 0.5);
  } else {
    car.scrape = Math.max(0, car.scrape - dt * 3);
  }
}

/** Simple circle collision between two cars: push apart, scrub a little speed. */
export function collideCars(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  const min = RULES.carRadius * 2;
  if (d >= min || d === 0) return;
  const push = (min - d) / 2;
  const nx = dx / d;
  const ny = dy / d;
  a.x -= nx * push; a.y -= ny * push;
  b.x += nx * push; b.y += ny * push;
  a.vx *= 0.985; a.vy *= 0.985;
  b.vx *= 0.985; b.vy *= 0.985;
}

export { wrapAngle };
