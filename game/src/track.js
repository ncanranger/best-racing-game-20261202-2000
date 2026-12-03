// Track geometry: a closed Catmull-Rom spline through TRACK_POINTS, sampled into
// a dense polyline with cumulative length, tangent and curvature per sample.
// Every distance/position question in the game goes through this module.
import { HALF_WIDTH, TRACK_POINTS } from './config.js';

const SAMPLES = 720;

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

function buildSamples() {
  const pts = TRACK_POINTS;
  const n = pts.length;
  const raw = [];
  const perSegment = Math.floor(SAMPLES / n);
  for (let i = 0; i < n; i += 1) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    for (let j = 0; j < perSegment; j += 1) raw.push(catmullRom(p0, p1, p2, p3, j / perSegment));
  }
  // Cumulative length + tangent + curvature per sample.
  const samples = raw.map((p, i) => ({ x: p[0], y: p[1], s: 0, tx: 0, ty: 0, curve: 0 }));
  let total = 0;
  for (let i = 1; i < samples.length; i += 1) {
    total += Math.hypot(samples[i].x - samples[i - 1].x, samples[i].y - samples[i - 1].y);
    samples[i].s = total;
  }
  total += Math.hypot(samples[0].x - samples[samples.length - 1].x, samples[0].y - samples[samples.length - 1].y);
  const count = samples.length;
  for (let i = 0; i < count; i += 1) {
    const prev = samples[(i - 1 + count) % count];
    const next = samples[(i + 1) % count];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    samples[i].tx = dx / len;
    samples[i].ty = dy / len;
    const a0 = Math.atan2(samples[i].y - prev.y, samples[i].x - prev.x);
    const a1 = Math.atan2(next.y - samples[i].y, next.x - samples[i].x);
    let d = a1 - a0;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    samples[i].curve = d; // signed turn per sample; |curve| big = tight corner
  }
  return { samples, total };
}

const { samples, total: length } = buildSamples();
export const TRACK_LENGTH = length;
export const TRACK_SAMPLES = samples;

function sampleAtDistance(d) {
  let dist = ((d % length) + length) % length;
  // Binary search the cumulative lengths.
  let lo = 0;
  let hi = samples.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].s < dist) lo = mid + 1;
    else hi = mid;
  }
  const i = lo;
  const prev = samples[(i - 1 + samples.length) % samples.length];
  const cur = samples[i];
  const segLen = cur.s - prev.s || 1;
  const f = Math.min(1, Math.max(0, (dist - prev.s) / segLen));
  return {
    x: prev.x + (cur.x - prev.x) * f,
    y: prev.y + (cur.y - prev.y) * f,
    tx: cur.tx, ty: cur.ty, curve: cur.curve,
    index: i,
  };
}

/** Point, tangent and curvature at progress t (0..1) around the lap. */
export function pointAt(t) {
  return sampleAtDistance(t * length);
}

/** Signed curvature at progress t; used for brake points and target speeds. */
export function curvatureAt(t) {
  return pointAt(t).curve;
}

/**
 * Nearest centreline sample to (x, y): returns { dist, lateral, progress, index }.
 * lateral is signed: positive = left of the direction of travel.
 * A coarse scan over every 4th sample, then a local refine, keeps it cheap.
 */
export function nearest(x, y) {
  let best = -1;
  let bestD = Infinity;
  const count = samples.length;
  for (let i = 0; i < count; i += 4) {
    const dx = samples[i].x - x;
    const dy = samples[i].y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = i; }
  }
  for (let k = -4; k <= 4; k += 1) {
    const i = (best + k + count) % count;
    const dx = samples[i].x - x;
    const dy = samples[i].y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = i; }
  }
  const s = samples[best];
  const dx = x - s.x;
  const dy = y - s.y;
  const lateral = dx * -s.ty + dy * s.tx; // left of travel is positive
  const along = dx * s.tx + dy * s.ty;
  const progress = (((s.s + along) % length) + length) % length / length;
  return { dist: Math.sqrt(bestD), lateral, progress, index: best, x: s.x, y: s.y };
}

/** True when the point is on the asphalt (inside the track edges). */
export function onTrack(x, y) {
  return nearest(x, y).dist <= HALF_WIDTH;
}

/** Push a point back inside the track: returns the clamped position + how far out it was. */
export function clampToTrack(x, y, margin) {
  const near = nearest(x, y);
  const limit = HALF_WIDTH + (margin ?? 0);
  if (near.dist <= limit) return { x, y, over: 0 };
  const s = samples[near.index];
  const scale = limit / near.dist;
  return {
    x: s.x + (x - s.x) * scale,
    y: s.y + (y - s.y) * scale,
    over: near.dist - limit,
  };
}

/** Progress (0..1) of the start/finish line: the spline point nearest the S/F marker. */
export function startProgress() {
  return nearest(640, 698).progress;
}
