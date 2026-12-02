// physics.js — one car's arcade handling: throttle, braking, steering
// with speed-scaled grip, drift when steering hard at speed, off-track
// drag, boost pads, wall scrapes and car-to-car push-apart.
import { CONFIG } from './config.js';

export function makeCar(driver, x, y, angle) {
  return {
    driver,
    x,
    y,
    angle,
    speed: 0,
    // Track progress: total distance travelled along the centreline.
    progress: 0,
    lap: 1,
    lapStartTime: 0,
    lastLapTime: null,
    bestLapTime: null,
    boost: 0, // seconds of boost remaining
    boostMeter: 1, // 0..1, refills slowly, spent by boost pads? pads are free
    offTrack: false,
    drifting: false,
    scraping: false,
    nearMiss: 0, // timer for near-miss feedback
    finished: false,
    finishTime: null,
    place: 0,
    // Steering smoothing for drift feel.
    steer: 0,
    smokeTimer: 0,
  };
}

// Clamp an angle difference into [-PI, PI].
export function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

// Advance one car one frame. `input` is { throttle: -1..1, steer: -1..1 }.
// `track` supplies the centreline; `events` collects feedback flags the
// renderer and audio read (smoke, sparks, boost, near-miss).
export function stepCar(car, input, track, dt, events) {
  const c = CONFIG;

  // --- boost ---
  let targetMax = c.maxSpeed;
  if (car.boost > 0) {
    car.boost -= dt;
    targetMax = c.boostSpeed;
    if (events) events.boost = true;
  }

  // --- throttle / brake / drag ---
  const throttle = input.throttle;
  if (throttle > 0) {
    car.speed += c.accel * throttle * dt * (1 - Math.max(0, car.speed) / (targetMax * 1.15));
  } else if (throttle < 0) {
    if (car.speed > 5) car.speed += c.brake * throttle * dt; // braking
    else car.speed += c.accel * 0.5 * throttle * dt; // reversing
  }
  const drag = car.offTrack ? c.offTrackDrag : c.drag;
  car.speed -= car.speed * drag * dt * 0.35;
  if (car.speed < -c.reverseSpeed) car.speed = -c.reverseSpeed;
  if (car.speed > targetMax) car.speed = Math.max(targetMax, car.speed - 500 * dt);

  // --- steering: less bite at very low speed, drift at high speed ---
  const speedFactor = Math.min(1, Math.abs(car.speed) / 180);
  const steerTarget = input.steer * speedFactor;
  car.steer += (steerTarget - car.steer) * Math.min(1, dt * 10);
  const grip = car.drifting ? c.driftGrip : c.grip;
  const turnRate = car.steer * c.steerRate * (car.speed >= 0 ? 1 : -1) * Math.min(1, Math.abs(car.speed) / 120);
  car.angle += turnRate * dt * (car.drifting ? 1.35 : 1);

  // Drift: hard steering while fast breaks the rear loose.
  const wasDrifting = car.drifting;
  car.drifting = Math.abs(car.steer) > 0.72 && Math.abs(car.speed) > c.driftSmokeSpeed;
  if (car.drifting && !wasDrifting && events) events.driftStart = true;

  // --- move ---
  const vx = Math.cos(car.angle) * car.speed;
  const vy = Math.sin(car.angle) * car.speed;
  car.x += vx * dt;
  car.y += vy * dt;

  // --- track relationship: progress, off-track, wall scrape ---
  const near = track.nearest(car.x, car.y);
  car.offTrack = near.dist > c.trackHalfWidth;
  const prevProgress = car.progress;
  // Progress chases the car's true centreline position. The difference is
  // wrapped to half a lap, then clamped to a per-frame slew well above
  // real movement: a corner cut or a grid start offset (the car begins
  // behind the line, up to 200 px from s=0) resyncs within a second
  // instead of freezing progress forever, which a hard reject would do.
  const prevS = ((prevProgress % track.length) + track.length) % track.length;
  let delta = near.s - prevS;
  if (delta < -track.length / 2) delta += track.length;
  if (delta > track.length / 2) delta -= track.length;
  const maxStep = 34;
  car.progress += Math.max(-maxStep, Math.min(maxStep, delta));

  // Wall scrape: beyond the runoff, the car kisses the barrier.
  car.scraping = false;
  const runoff = c.trackHalfWidth + 26;
  if (near.dist > runoff) {
    car.scraping = true;
    car.speed *= 1 - c.wallScrapeSlow * dt;
    // Push the car back inside the runoff so it cannot leave the world.
    const push = near.dist - runoff;
    const nx = Math.cos(track.heading[near.index] + Math.PI / 2);
    const ny = Math.sin(track.heading[near.index] + Math.PI / 2);
    const side = near.lateral >= 0 ? 1 : -1;
    car.x -= nx * side * push * 0.9;
    car.y -= ny * side * push * 0.9;
    if (events) events.scrape = true;
  }

  // --- boost pads ---
  for (const pad of track.boostPads) {
    let d = Math.abs(near.s - pad.s);
    d = Math.min(d, track.length - d);
    if (d < CONFIG.boostPadLength / 2 && Math.abs(near.lateral) < c.trackHalfWidth * 0.8) {
      if (car.boost <= 0.05 && car.speed > 60) {
        car.boost = c.boostDuration;
        if (events) events.boostPad = true;
      }
    }
  }

  // --- drift smoke puffs ---
  if (car.drifting) {
    car.smokeTimer -= dt;
    if (car.smokeTimer <= 0) {
      car.smokeTimer = 0.05;
      if (events) {
        events.smoke = events.smoke || [];
        const back = -car.angle;
        events.smoke.push({
          x: car.x + Math.cos(back) * 20 + (Math.random() - 0.5) * 10,
          y: car.y + Math.sin(back) * 20 + (Math.random() - 0.5) * 10,
          life: 0.6,
        });
      }
    }
  }
  return car;
}

// Resolve overlaps between cars: push both apart, swap a little speed.
export function resolveCollisions(cars, events) {
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const min = CONFIG.carRadius * 2;
      if (d > 0.01 && d < min) {
        const push = (min - d) / 2;
        const nx = dx / d;
        const ny = dy / d;
        a.x -= nx * push;
        a.y -= ny * push;
        b.x += nx * push;
        b.y += ny * push;
        // A gentle speed exchange so bumps cost momentum.
        const avg = (a.speed + b.speed) / 2;
        a.speed = avg * 0.94;
        b.speed = avg * 0.94;
        // Near-miss is the opposite: close, fast, no touch. Handled in ai.js.
        if (events) events.bump = true;
      }
    }
  }
}

// Speed shown on the HUD, in km/h.
export function speedKmh(car) {
  return Math.round(Math.abs(car.speed) * CONFIG.kmhFactor);
}
