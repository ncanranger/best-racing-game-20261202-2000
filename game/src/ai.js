// AI drivers: pure-pursuit steering toward a lookahead point on the centreline,
// a curvature-based target speed (brake BEFORE the corner, not in it), an
// overtake offset when a car is ahead, and rubber-banding so the field stays
// close for the whole race. The same driver also steers the player's car in
// screenshot scenes, so the shots show real racing.
import { RULES } from './config.js';
import { curvatureAt, nearest, pointAt, TRACK_LENGTH } from './track.js';
import { wrapAngle } from './physics.js';

/**
 * Target speed at progress t for a car spec: slow where the track bends ahead.
 * Looks 120–320 px ahead so braking happens before the corner.
 */
export function targetSpeedAt(t, spec, skill) {
  let worst = 0;
  for (let d = 40; d <= 320; d += 40) {
    const c = Math.abs(curvatureAt(((t * TRACK_LENGTH + d) / TRACK_LENGTH) % 1));
    if (c > worst) worst = c;
  }
  // Curvature per sample is small; a hairpin reads ~0.06-0.09, a sweeper ~0.015.
  // The floor matters: at the hairpin's ~36 px radius a car needs
  // speed <= turnRate * radius (MAGMA: 2.6 * 36 ~= 94 px/s) to hold the line,
  // so the floor must be low enough that no car arrives too fast to turn.
  const cornerFactor = Math.max(0.30, 1 - worst * 9);
  return spec.maxSpeed * cornerFactor * (0.92 + skill * 0.08);
}

/**
 * Drive one AI car. cars: all cars (for slipstream + overtaking). leader: the
 * current race leader (rubber-band reference). dt in seconds.
 * Returns { steer, throttle, brake, boost }.
 */
export function driveAI(car, rival, cars, leader, dt) {
  const spec = car.spec;
  const t = car.progress;

  // Lookahead point: further ahead the faster we go. Off the track, look
  // much closer in, so the car turns back toward the centreline at once
  // instead of sailing past it — the recovery from a wide moment.
  const lookDist = (car.offTrack ? 0.5 : 1) * (55 + Math.abs(car.speed) * 0.42);
  const look = pointAt(((t * TRACK_LENGTH + lookDist) / TRACK_LENGTH) % 1);

  // Overtake offset: if a car is close ahead, aim a car-width to the side of it.
  let offset = 0;
  let nearestAhead = null;
  let nearestGap = Infinity;
  for (const other of cars) {
    if (other === car) continue;
    let gap = other.progress - car.progress;
    if (gap < -0.5) gap += 1;
    if (gap < 0) gap += 1;
    const dist = gap * TRACK_LENGTH;
    if (dist > 0 && dist < 150 && dist < nearestGap) { nearestGap = dist; nearestAhead = other; }
  }
  if (nearestAhead) {
    // Pass on the side with more room, more aggressively for aggressive rivals.
    const side = nearestAhead.x - car.x !== 0 ? Math.sign((nearestAhead.y - car.y) * Math.cos(car.angle) - (nearestAhead.x - car.x) * Math.sin(car.angle)) : 1;
    offset = -side * 20 * (0.5 + rival.aggression * 0.5);
  }

  // Steer toward the lookahead point (offset sideways for overtakes).
  const ox = -look.ty * offset;
  const oy = look.tx * offset;
  const tx = look.x + ox - car.x;
  const ty = look.y + oy - car.y;
  const wantAngle = Math.atan2(ty, tx);
  let steer = wrapAngle(wantAngle - car.angle) / 0.6;
  steer = Math.max(-1, Math.min(1, steer));

  // Speed: brake late (or early) per personality, then hold the target speed.
  // Off the track, back off further: the run-off is for recovering, not racing.
  const target = targetSpeedAt(t, spec, rival.skill) * (1 + rival.brakeLate * 0.1) * (car.offTrack ? 0.8 : 1);
  const brake = car.speed > target + 12;
  const throttle = brake ? 0 : 1;

  // Boost on straights when the meter is decent and nobody is right ahead.
  const straightAhead = Math.abs(curvatureAt(((t * TRACK_LENGTH + 200) / TRACK_LENGTH) % 1)) < 0.012;
  const boost = straightAhead && car.boost > 55 && !nearestAhead && car.speed > 200 && car.overheat <= 0;

  // Rubber-band vs the race LEADER (not the player): a trailing AI gains up
  // to +13%, a leading AI loses up to -10%. The band is measured on unwrapped
  // race distance, so it stays correct across laps. This keeps the whole
  // FIELD close, not just the cars around the player.
  let band = 1;
  if (leader && leader !== car && !leader.finished) {
    let gap = (leader.progress - car.progress) * TRACK_LENGTH;
    if (gap > TRACK_LENGTH / 2) gap -= TRACK_LENGTH;
    if (gap < -TRACK_LENGTH / 2) gap += TRACK_LENGTH;
    const leaderLapLead = (leader.lap - car.lap) * TRACK_LENGTH;
    const totalGap = leaderLapLead + gap;
    if (totalGap > 0) band = 1 + Math.min(1, totalGap / RULES.rubberBandNear) * RULES.rubberBandHelp;
    else band = 1 - Math.min(1, -totalGap / RULES.rubberBandNear) * RULES.rubberBandHurt;
  }

  return { steer, throttle, brake, boost, band };
}

/** Slipstream check: is `car` tucked behind `other` closely enough? */
export function inSlipstream(car, other) {
  const dx = other.x - car.x;
  const dy = other.y - car.y;
  const dist = Math.hypot(dx, dy);
  if (dist > RULES.slipstreamDist || dist < 8) return false;
  const ahead = Math.atan2(dy, dx);
  return Math.abs(wrapAngle(ahead - car.angle)) < RULES.slipstreamAngle;
}

/** The autopilot used by screenshot scenes: a mid-skill AI with no rubber-band. */
export function autopilot(car, cars) {
  const fake = { skill: 0.94, aggression: 0.6, brakeLate: 0.05 };
  const out = driveAI(car, fake, cars, null, 1 / 60);
  out.band = 1;
  return out;
}
