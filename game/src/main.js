// main.js — the game loop and state machine for Ember Coast Grand Prix.
// States: title -> countdown -> race -> paused -> finished. A ?shot=
// query stages a deterministic screenshot scene instead of live play.
import { CONFIG } from './config.js';
import { Track } from './track.js';
import { Input } from './input.js';
import { Renderer } from './render.js';
import { RaceAudio } from './audio.js';
import { stepCar, resolveCollisions, speedKmh } from './physics.js';
import { aiDrive } from './ai.js';
import { buildShotScene, buildRace, assignPlaces } from './shots.js';

const canvas = document.getElementById('game');
canvas.width = CONFIG.viewWidth;
canvas.height = CONFIG.viewHeight;

const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');
const shotSeed = Number(params.get('seed') || '1');

const track = new Track(shotSeed);
const input = new Input(canvas);
const renderer = new Renderer(canvas);
const audio = new RaceAudio();

let race;
let paused = false;
let lastBeep = -1;

function newRace() {
  race = buildRace(track, shotSeed);
  race.state = 'title';
  race.input = input;
  paused = false;
  lastBeep = -1;
}

function startCountdown() {
  race.state = 'countdown';
  race.countdown = CONFIG.countdownSeconds;
  race.cars.forEach((car) => {
    car.lapStartTime = 0;
  });
  audio.ensure();
}

function startRace() {
  race.state = 'race';
  race.raceTime = 0;
  race.cars.forEach((car) => {
    car.lapStartTime = 0;
  });
  renderer.flash('GO!', '#7ee787');
  audio.finishFanfare();
}

function restartRace() {
  const keepState = race.state;
  newRace();
  race.state = keepState === 'finished' ? 'countdown' : 'title';
  if (race.state === 'countdown') startCountdown();
}

function finishRace() {
  race.state = 'finished';
  audio.finishFanfare();
  const player = race.cars[0];
  renderer.flash(player.place === 1 ? 'YOU WIN!' : `P${player.place} — RACE OVER`, '#ffd23e');
}

// One live frame: read input, advance the sim, draw.
function frame(dt) {
  // Global keys.
  if (input.wasPressed('m')) {
    audio.setMuted(!audio.muted);
  }
  if (input.wasPressed('r') && race.state !== 'title') {
    restartRace();
  }

  switch (race.state) {
    case 'title': {
      if (input.wasPressed('enter') || input.clickedIn(490, 420, 300, 64)) {
        audio.ensure();
        startCountdown();
      }
      break;
    }
    case 'countdown': {
      race.countdown -= dt;
      const n = Math.ceil(race.countdown);
      if (n !== lastBeep && n > 0) {
        lastBeep = n;
        audio.countdownBeep(false);
      }
      if (race.countdown <= 0) {
        audio.countdownBeep(true);
        startRace();
      }
      break;
    }
    case 'race': {
      if (input.wasPressed('p')) {
        paused = !paused;
      }
      if (paused) break;
      driveLive(dt);
      break;
    }
    case 'finished': {
      if (input.wasPressed('enter') || input.clickedIn(500, 644, 280, 56)) {
        restartRace();
      }
      break;
    }
    default:
      break;
  }
  draw();
}

function driveLive(dt) {
  const events = { smoke: [] };
  const player = race.cars[0];
  const drive = input.drive();
  stepCar(player, drive, track, dt, events);
  if (events.boostPad) {
    renderer.flash('BOOST!', '#00e5ff');
    audio.boostWhoosh();
  }
  if (events.scrape) {
    race.sparks.push({
      x: player.x + (Math.random() - 0.5) * 30,
      y: player.y + (Math.random() - 0.5) * 30,
      life: 0.3,
    });
  }
  race.cars.forEach((car, i) => {
    if (car.driver.isPlayer || car.finished) return;
    const brainInput = aiDrive(race.brains[i], car, track, race.raceTime, dt, race.cars);
    stepCar(car, brainInput, track, dt, { smoke: [] });
  });
  resolveCollisions(race.cars, events);
  race.raceTime += dt;
  race.time += dt;

  // Boost meter: drains while boosting, refills while racing.
  if (player.boost > 0) player.boostMeter = Math.max(0, player.boostMeter - dt / 1.5);
  else player.boostMeter = Math.min(1, player.boostMeter + dt / 6);

  // Lap counting and finish detection for every car.
  race.cars.forEach((car) => {
    if (car.finished) return;
    const lap = Math.floor(car.progress / track.length) + 1;
    if (lap > car.lap) {
      const lapTime = race.raceTime - car.lapStartTime;
      car.lastLapTime = lapTime;
      if (!car.bestLapTime || lapTime < car.bestLapTime) car.bestLapTime = lapTime;
      car.lap = lap;
      car.lapStartTime = race.raceTime;
      if (car.driver.isPlayer) {
        renderer.flash(lap <= CONFIG.lapsToWin ? `LAP ${lap}/${CONFIG.lapsToWin}` : 'FINAL LAP!', '#ffd23e');
        audio.beep(660, 0.15, 'triangle', 0.2);
      }
      if (car.lap > CONFIG.lapsToWin) {
        car.finished = true;
        car.finishTime = race.raceTime;
      }
    }
  });

  // Places: finished cars rank by finish time, the rest by progress.
  assignPlaces(race.cars);

  // Near-miss feedback for the player.
  if (player.nearMiss > 0 && !race.nearMissShown) {
    race.nearMissShown = true;
    renderer.flash('NEAR MISS!', '#ff9f43');
  }
  if (player.nearMiss <= 0) race.nearMissShown = false;

  // Smoke particles.
  for (const s of events.smoke || []) {
    race.particles.push({ x: s.x, y: s.y, life: 0.6, maxLife: 0.6, size: 14 });
  }

  // Top speed.
  const kmh = speedKmh(player);
  if (kmh > race.topSpeedKmh) race.topSpeedKmh = kmh;

  // Audio follows the player.
  audio.update(Math.abs(player.speed), CONFIG.maxSpeed, player.drifting, player.boost > 0);

  // Everyone finished? The player's own finish ends the race.
  if (player.finished) {
    // Let the rivals trickle in for a moment, then show results.
    const allIn = race.cars.every((c) => c.finished);
    if (allIn || race.raceTime - player.finishTime > 6) {
      race.cars.forEach((c) => {
        if (!c.finished) {
          c.finished = true;
          c.finishTime = race.raceTime + 1;
        }
      });
      finishRace();
    }
  }
}

function draw() {
  const ctx = renderer.ctx;
  if (shotName) {
    // Staged screenshot: the world plus HUD, no menus.
    renderer.drawWorld(race, 1 / 60);
    if (race.state === 'countdown') renderer.drawCountdown(race);
    if (race.state === 'finished') renderer.drawResults(race);
    else renderer.drawHud(race);
    return;
  }
  switch (race.state) {
    case 'title':
      renderer.drawWorld(race, 1 / 60);
      renderer.drawTitle(race);
      break;
    case 'countdown':
      renderer.drawWorld(race, 1 / 60);
      renderer.drawHud(race);
      renderer.drawCountdown(race);
      break;
    case 'race':
      renderer.drawWorld(race, 1 / 60);
      renderer.drawHud(race);
      if (paused) renderer.drawPause();
      break;
    case 'finished':
      renderer.drawWorld(race, 1 / 60);
      renderer.drawHud(race);
      renderer.drawResults(race);
      break;
    default:
      break;
  }
}

// ---- boot ---------------------------------------------------------------

if (shotName) {
  // Deterministic staged scene: no live loop needed, one frame is the shot.
  race = buildShotScene(shotName, track, shotSeed);
  race.input = input;
  race.state = shotName === 'end' ? 'finished' : race.state;
  if (shotName === 'start') race.state = 'countdown';
  draw();
  document.title = `Ember Coast GP — shot ${shotName}`;
} else {
  newRace();
  let last = performance.now();
  const loop = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    frame(dt);
    input.endFrame();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
