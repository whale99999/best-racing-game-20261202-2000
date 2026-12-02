// ai.js — rival drivers and the autopilot used by staged screenshots.
// Each rival steers toward a lookahead point on the centreline, throttles
// by corner speed, and carries its own skill, line offset and jitter so
// the field spreads out and stays close through a whole race.
import { CONFIG } from './config.js';
import { angleDiff } from './physics.js';
import { mulberry32, range } from './random.js';

// Per-driver racing line: a fixed lateral offset plus a seeded wobble.
export function makeDriverBrain(driver, seed) {
  const rng = mulberry32(seed * 131 + driver.name.length * 17 + 5);
  return {
    driver,
    lineOffset: range(rng, -55, 55),
    aggression: range(rng, 0.9, 1.08),
    wobblePhase: rng() * Math.PI * 2,
    wobbleSpeed: range(rng, 0.4, 0.9),
    mistakeTimer: range(rng, 6, 14),
    mistake: 0,
  };
}

// One AI decision: { throttle, steer } for this car this frame.
export function aiDrive(brain, car, track, raceTime, dt, allCars) {
  const near = track.nearest(car.x, car.y);
  const lookahead = 90 + Math.abs(car.speed) * 0.55;
  const targetS = near.s + lookahead;
  const target = track.pointAt(targetS);
  const targetHeading = track.headingAt(targetS);

  // Racing line: centreline plus this driver's offset, with a slow wobble.
  const wobble = Math.sin(raceTime * brain.wobbleSpeed + brain.wobblePhase) * 18;
  const off = brain.lineOffset + wobble;
  const nx = Math.cos(targetHeading + Math.PI / 2);
  const ny = Math.sin(targetHeading + Math.PI / 2);
  const tx = target[0] + nx * off;
  const ty = target[1] + ny * off;

  const desired = Math.atan2(ty - car.y, tx - car.x);
  let steer = angleDiff(desired, car.angle) * 1.9;
  steer = Math.max(-1, Math.min(1, steer));

  // Occasional mistakes: a rival brakes late and runs wide for a moment.
  brain.mistakeTimer -= dt;
  if (brain.mistakeTimer <= 0) {
    brain.mistake = range(mulberry32((raceTime * 1000) | 0), 0.5, 1.2);
    brain.mistakeTimer = range(mulberry32((raceTime * 977) | 0 + 7), 8, 18);
  }
  if (brain.mistake > 0) {
    brain.mistake -= dt;
    steer *= 0.4;
  }

  // Throttle: corner speed at the lookahead point, scaled by skill.
  const corner = track.cornerSpeedAt(targetS) * brain.driver.skill * brain.aggression;
  // Rubber-banding: a rival far behind the leader gets a little help,
  // one far ahead eases off, so the field stays close all race.
  let rubber = 0;
  if (allCars && allCars.length > 1) {
    const leader = Math.max(...allCars.map((c) => c.progress));
    const gap = leader - car.progress;
    rubber = Math.max(-30, Math.min(40, gap * CONFIG.rubberBand));
  }
  const targetSpeed = corner + rubber;
  let throttle = 1;
  if (car.speed > targetSpeed) throttle = 0.25;
  if (car.speed > targetSpeed + 120) throttle = -0.6;

  // Avoid the car ahead: lift off rather than ram it.
  for (const other of allCars || []) {
    if (other === car) continue;
    const dx = other.x - car.x;
    const dy = other.y - car.y;
    const d = Math.hypot(dx, dy);
    const ahead = dx * Math.cos(car.angle) + dy * Math.sin(car.angle);
    if (d < 70 && ahead > 0 && other.progress > car.progress) {
      throttle = Math.min(throttle, 0.15);
      steer += dx * 0.002 * (dy > 0 ? -1 : 1);
    }
  }

  return { throttle, steer: Math.max(-1, Math.min(1, steer)) };
}

// The autopilot that drives the player's car in staged screenshots:
// same brain, perfect line, `skill` scales its corner speed (1.0 is the
// player's true pace; lower puts the car mid-pack for a busier shot).
export function autopilotDrive(car, track, raceTime, dt, allCars, skill = 1.0) {
  const brain = {
    driver: { skill },
    lineOffset: 0,
    aggression: 1.0,
    wobblePhase: 0,
    wobbleSpeed: 0,
    mistakeTimer: 999,
    mistake: 0,
  };
  return aiDrive(brain, car, track, raceTime, dt, allCars);
}
