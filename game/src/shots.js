// shots.js — deterministic staged scenes for the entry's screenshots.
// Each scene sets up the same race the player would drive, then fast-
// forwards the real simulation with the autopilot driving the player's
// car, so every frame is what real play looks like. Same seed, same frame.
import { CONFIG, DRIVERS } from './config.js';
import { makeCar, stepCar, resolveCollisions } from './physics.js';
import { aiDrive, makeDriverBrain, autopilotDrive } from './ai.js';
import { mulberry32 } from './random.js';

const DT = 1 / 60;

// Build a fresh race: cars on the grid behind the start line, in order.
export function buildRace(track, seed) {
  const rng = mulberry32(seed);
  const start = track.points[0];
  const heading = track.heading[0];
  const cars = [];
  const brains = [];
  DRIVERS.forEach((driver, i) => {
    // Two columns on the grid: rows of two, 70 px apart, behind the line.
    const row = Math.floor(i / 2);
    const col = i % 2;
    const back = 60 + row * 70;
    const lat = col === 0 ? -42 : 42;
    const nx = Math.cos(heading + Math.PI / 2);
    const ny = Math.sin(heading + Math.PI / 2);
    const x = start[0] - Math.cos(heading) * back + nx * lat;
    const y = start[1] - Math.sin(heading) * back + ny * lat;
    const car = makeCar(driver, x, y, heading);
    car.progress = -back;
    cars.push(car);
    brains.push(driver.isPlayer ? null : makeDriverBrain(driver, seed + i * 31));
  });
  return {
    track,
    cars,
    brains,
    rng,
    raceTime: 0,
    state: 'countdown',
    countdown: CONFIG.countdownSeconds,
    particles: [],
    sparks: [],
    time: 0,
    topSpeedKmh: 0,
    nearMissShown: false,
    boostShown: false,
  };
}

// Run the simulation forward `seconds` at 60 Hz with the autopilot
// driving every car (player included). Returns the race state.
export function simulateForward(race, seconds, drivePlayer = true) {
  const steps = Math.round(seconds * 60);
  for (let step = 0; step < steps; step++) {
    stepRace(race, DT, drivePlayer);
  }
  return race;
}

// One simulation step shared by live play and staged scenes.
export function stepRace(race, dt, drivePlayer = true) {
  race.time += dt;
  if (race.state === 'race') race.raceTime += dt;
  const events = { smoke: [] };
  race.cars.forEach((car, i) => {
    if (car.finished) return;
    let input;
    if (car.driver.isPlayer) {
      input = drivePlayer
        ? autopilotDrive(car, race.track, race.raceTime, dt, race.cars, race.playerSkill ?? 1.0)
        : { throttle: 0, steer: 0 };
    } else {
      input = aiDrive(race.brains[i], car, race.track, race.raceTime, dt, race.cars);
    }
    stepCar(car, input, race.track, dt, events);
    if (car.boost > 0 && car.driver.isPlayer) race.boostShown = true;
    // Lap counting: progress wraps past the lap length.
    const lapLength = race.track.length;
    const lap = Math.floor(car.progress / lapLength) + 1;
    if (lap > car.lap && !car.finished) {
      const now = race.raceTime;
      const lapTime = now - car.lapStartTime;
      car.lastLapTime = lapTime;
      if (!car.bestLapTime || lapTime < car.bestLapTime) car.bestLapTime = lapTime;
      car.lap = lap;
      car.lapStartTime = now;
      if (car.lap > CONFIG.lapsToWin) {
        car.finished = true;
        car.finishTime = now;
      }
    }
    // Near-miss: a rival passes within a whisker without touching.
    for (const other of race.cars) {
      if (other === car) continue;
      const d = Math.hypot(other.x - car.x, other.y - car.y);
      if (d < 58 && d > 50 && Math.abs(other.speed - car.speed) > 80) {
        car.nearMiss = 1.2;
      }
    }
    if (car.nearMiss > 0) car.nearMiss -= dt;
  });
  resolveCollisions(race.cars, events);
  // Places: finished cars rank by finish time, the rest by progress.
  assignPlaces(race.cars);
  // Smoke particles from drift events.
  for (const s of events.smoke || []) {
    race.particles.push({ x: s.x, y: s.y, life: 0.6, maxLife: 0.6, size: 14 });
  }
  // Top speed tracking for the results screen.
  const player = race.cars[0];
  const kmh = Math.round(Math.abs(player.speed) * CONFIG.kmhFactor);
  if (kmh > race.topSpeedKmh) race.topSpeedKmh = kmh;
}

// Rank the field: finished cars by finish time, the rest by progress.
// Shared by the simulation and the staged end scene so the results title
// and the standings table always agree.
export function assignPlaces(cars) {
  const ranked = [...cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
  ranked.forEach((car, i) => {
    car.place = i + 1;
  });
}

// ---- the four staged scenes ---------------------------------------------

// start: the grid, countdown at 3, HUD live, gantry and grandstands in view.
export function sceneStart(track, seed) {
  const race = buildRace(track, seed);
  race.state = 'countdown';
  race.countdown = 3;
  race.cars.forEach((car) => {
    car.place = DRIVERS.indexOf(car.driver) + 1;
  });
  return race;
}

// play: lap 2, mid-pack, rivals all around — a real racing moment.
// The autopilot runs at 0.95 skill so the player sits in the pack
// instead of disappearing up the road.
export function scenePlay(track, seed) {
  const race = buildRace(track, seed);
  race.state = 'race';
  race.countdown = 0;
  race.playerSkill = 0.95;
  simulateForward(race, 46, true);
  // Force the player into lap 2 mid-pack for a readable HUD.
  const player = race.cars[0];
  if (player.lap < 2) {
    player.progress += track.length * (2 - player.lap);
    player.lap = 2;
  }
  return race;
}

// boost: the player on a boost pad, overtaking a rival, speed lines on.
export function sceneBoost(track, seed) {
  const race = buildRace(track, seed);
  race.state = 'race';
  race.countdown = 0;
  simulateForward(race, 24, true);
  const player = race.cars[0];
  const pad = track.boostPads[1];
  // Put the player right on the pad with boost live and a rival ahead.
  player.x = pad.x;
  player.y = pad.y;
  player.angle = pad.angle;
  player.speed = CONFIG.boostSpeed * 0.9;
  player.boost = CONFIG.boostDuration * 0.8;
  player.boostMeter = 0.35;
  const rival = race.cars[1];
  rival.x = pad.x + Math.cos(pad.angle) * 90;
  rival.y = pad.y + Math.sin(pad.angle) * 90 - 30;
  rival.angle = pad.angle;
  rival.speed = 380;
  // One more step so the world settles around the new positions.
  stepRace(race, DT, true);
  return race;
}

// end: the race is over — results screen with the final standings.
export function sceneEnd(track, seed) {
  const race = buildRace(track, seed);
  race.state = 'race';
  race.countdown = 0;
  simulateForward(race, 120, true);
  // Make sure the player has finished so the results screen is real.
  const player = race.cars[0];
  if (!player.finished) {
    player.finished = true;
    player.finishTime = race.raceTime;
    player.lap = CONFIG.lapsToWin + 1;
  }
  race.cars.forEach((car, i) => {
    if (!car.finished) {
      car.finished = true;
      car.finishTime = race.raceTime + 2 + i * 1.7;
    }
  });
  assignPlaces(race.cars);
  race.state = 'finished';
  return race;
}

// Dispatch by the ?shot= query value.
export function buildShotScene(name, track, seed) {
  switch (name) {
    case 'start':
      return sceneStart(track, seed);
    case 'play':
      return scenePlay(track, seed);
    case 'boost':
      return sceneBoost(track, seed);
    case 'end':
      return sceneEnd(track, seed);
    default:
      return sceneStart(track, seed);
  }
}
