// render.js — everything the player sees: the sunset-coast circuit, the
// cars, the particles, and the whole HUD (lap, position, timer, speed,
// boost meter, minimap, position tower), plus title, countdown, pause
// and results screens. All drawing is plain canvas 2D, no images.
import { CONFIG } from './config.js';
import { speedKmh } from './physics.js';

const TAU = Math.PI * 2;

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function formatTime(t) {
  if (t == null || !isFinite(t)) return '--:--.-';
  // Round to tenths first so 119.99 s shows as 2:00.0, never 1:60.0.
  const tenths = Math.round(t * 10);
  const m = Math.floor(tenths / 600);
  const s = (tenths % 600) / 10;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.flashMessages = []; // { text, color, ttl }
    this.speedLines = [];
  }

  flash(text, color = '#ffffff') {
    this.flashMessages.push({ text, color, ttl: 1.6 });
  }

  // ---- world -----------------------------------------------------------

  drawWorld(state, dt) {
    const ctx = this.ctx;
    const { track } = state;
    const c = CONFIG.colors;
    const W = CONFIG.viewWidth;
    const H = CONFIG.viewHeight;
    const player = state.cars[0];

    // Camera: follow the player, look a little ahead, north-up.
    const look = 0.35;
    const cx = player.x + Math.cos(player.angle) * 120 * look;
    const cy = player.y + Math.sin(player.angle) * 120 * look;
    const zoom = CONFIG.cameraZoom * (player.boost > 0 ? 0.94 : 1);
    ctx.save();
    ctx.clearRect(0, 0, W, H);
    ctx.translate(W / 2, H / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-cx, -cy);

    this.drawGrass(ctx, state);
    this.drawSand(ctx, state);
    this.drawAsphalt(ctx, state);
    this.drawBoostPads(ctx, state);
    this.drawStartLine(ctx, state);
    this.drawGrandstands(ctx, state);
    this.drawPalms(ctx, state);
    this.drawCars(ctx, state);
    this.drawParticles(ctx, state, dt);

    ctx.restore();

    // Boost speed lines, in screen space.
    if (player.boost > 0) this.drawSpeedLines(ctx, dt);
  }

  drawGrass(ctx, state) {
    const c = CONFIG.colors;
    ctx.fillStyle = c.grass;
    ctx.fillRect(-200, -200, CONFIG.worldWidth + 400, CONFIG.worldHeight + 400);
    // Mowing stripes: alternating bands across the whole field.
    ctx.fillStyle = c.grassDark;
    for (let y = 0; y < CONFIG.worldHeight; y += 240) {
      ctx.fillRect(0, y, CONFIG.worldWidth, 120);
    }
    // A sandy beach along the top edge — the coast this circuit is named for.
    ctx.fillStyle = c.sand;
    ctx.fillRect(0, 0, CONFIG.worldWidth, 90);
    ctx.fillStyle = '#7ec8e3';
    ctx.fillRect(0, 0, CONFIG.worldWidth, 34);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    for (let x = 0; x < CONFIG.worldWidth; x += 260) {
      ctx.beginPath();
      ctx.ellipse(x + 60, 20, 90, 7, 0, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = '#1c4d6b';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('EMBER COAST', 40, 78);
  }

  drawSand(ctx, state) {
    ctx.fillStyle = CONFIG.colors.sand;
    for (const p of state.track.sandPatches) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.beginPath();
      ctx.ellipse(0, 0, p.rx, p.ry, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  tracePath(ctx, points, close = true) {
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
    if (close) ctx.closePath();
  }

  // Offset polyline at a signed distance from the centreline.
  offsetPoints(track, dist) {
    const out = [];
    for (let i = 0; i < track.count; i++) {
      const p = track.points[i];
      const h = track.heading[i];
      const nx = Math.cos(h + Math.PI / 2);
      const ny = Math.sin(h + Math.PI / 2);
      out.push([p[0] + nx * dist, p[1] + ny * dist]);
    }
    return out;
  }

  drawAsphalt(ctx, state) {
    const track = state.track;
    const c = CONFIG.colors;
    const half = CONFIG.trackHalfWidth;

    // Curbs: red and white dashes on both edges.
    for (const side of [-1, 1]) {
      const edge = this.offsetPoints(track, side * (half + 8));
      ctx.lineWidth = 16;
      ctx.lineJoin = 'round';
      ctx.setLineDash([46, 46]);
      ctx.strokeStyle = c.curbRed;
      this.tracePath(ctx, edge);
      ctx.stroke();
      ctx.setLineDash([46, 46]);
      ctx.lineDashOffset = 46;
      ctx.strokeStyle = c.curbWhite;
      this.tracePath(ctx, edge);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;
    }

    // Asphalt ribbon.
    ctx.lineWidth = half * 2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = c.asphalt;
    this.tracePath(ctx, track.points);
    ctx.stroke();
    // Darker edge lines.
    ctx.lineWidth = 4;
    for (const side of [-1, 1]) {
      ctx.strokeStyle = c.asphaltEdge;
      this.tracePath(ctx, this.offsetPoints(track, side * (half - 4)));
      ctx.stroke();
    }
    // Dashed centre line.
    ctx.lineWidth = 5;
    ctx.setLineDash([34, 44]);
    ctx.strokeStyle = c.lineWhite;
    this.tracePath(ctx, track.points);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  drawBoostPads(ctx, state) {
    const track = state.track;
    const half = CONFIG.trackHalfWidth;
    for (const pad of track.boostPads) {
      ctx.save();
      ctx.translate(pad.x, pad.y);
      ctx.rotate(pad.angle);
      const pulse = 0.65 + 0.35 * Math.sin(state.time * 6 + pad.s);
      ctx.fillStyle = `rgba(0, 229, 255, ${0.55 * pulse})`;
      ctx.fillRect(-CONFIG.boostPadLength / 2, -half + 10, CONFIG.boostPadLength, (half - 10) * 2);
      ctx.fillStyle = '#e8feff';
      // Chevrons pointing along the race direction.
      for (let k = -1; k <= 1; k++) {
        const x = k * 34;
        ctx.beginPath();
        ctx.moveTo(x - 16, -46);
        ctx.lineTo(x + 16, 0);
        ctx.lineTo(x - 16, 46);
        ctx.lineTo(x - 2, 0);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }

  drawStartLine(ctx, state) {
    const track = state.track;
    const half = CONFIG.trackHalfWidth;
    const p = track.points[0];
    const h = track.heading[0];
    ctx.save();
    ctx.translate(p[0], p[1]);
    ctx.rotate(h);
    // Checkered finish line across the asphalt: 2 rows along the track,
    // 12 squares across its width.
    const rows = 2;
    const cols = 12;
    const cw = (half * 2) / cols;
    const ch = 26;
    for (let r = 0; r < rows; r++) {
      for (let col = 0; col < cols; col++) {
        ctx.fillStyle = (r + col) % 2 === 0 ? '#111111' : '#ffffff';
        ctx.fillRect(-ch / 2 + r * (ch / rows), -half + col * cw, ch / rows, cw);
      }
    }
    // Gantry over the line.
    ctx.fillStyle = CONFIG.colors.gantry;
    ctx.fillRect(-8, -half - 26, 16, 26);
    ctx.fillRect(-8, half, 16, 26);
    ctx.fillRect(-8, -half - 26, 16, half * 2 + 52);
    ctx.fillStyle = '#ffd23e';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.save();
    ctx.translate(0, -half - 34);
    ctx.fillText('START / FINISH', 0, 0);
    ctx.restore();
    ctx.restore();
  }

  drawGrandstands(ctx, state) {
    for (const g of state.track.grandstands) {
      ctx.fillStyle = '#5b6470';
      roundRect(ctx, g.x, g.y, g.w, g.h, 6);
      ctx.fill();
      // Rows of tiny spectators, seeded colours.
      for (let i = 0; i < 48; i++) {
        const sx = g.x + 14 + (i % 16) * 24;
        const sy = g.y + 10 + Math.floor(i / 16) * 13;
        const hue = (i * 47) % 360;
        ctx.fillStyle = `hsl(${hue}, 70%, 60%)`;
        ctx.fillRect(sx, sy, 9, 9);
      }
      ctx.fillStyle = '#ffd23e';
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('GRANDSTAND', g.x + g.w / 2, g.y + g.h + 16);
    }
  }

  drawPalms(ctx, state) {
    for (const palm of state.track.palms) {
      ctx.save();
      ctx.translate(palm.x, palm.y);
      ctx.rotate(palm.lean);
      ctx.strokeStyle = '#8a6b45';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -palm.r * 1.6);
      ctx.stroke();
      ctx.fillStyle = '#2f9e44';
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * TAU + palm.phase;
        ctx.beginPath();
        ctx.ellipse(
          Math.cos(a) * palm.r * 0.9,
          -palm.r * 1.6 + Math.sin(a) * palm.r * 0.5,
          palm.r * 0.95,
          palm.r * 0.32,
          a,
          0,
          TAU,
        );
        ctx.fill();
      }
      ctx.fillStyle = '#7a5a35';
      ctx.beginPath();
      ctx.arc(0, -palm.r * 1.4, 4, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  drawCars(ctx, state) {
    // Draw rivals first, player last so the hero car is always on top.
    const ordered = [...state.cars].sort((a, b) => (a.driver.isPlayer ? 1 : 0) - (b.driver.isPlayer ? 1 : 0));
    for (const car of ordered) this.drawCar(ctx, car, state);
  }

  drawCar(ctx, car, state) {
    const c = CONFIG;
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.angle);

    // Drop shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    roundRect(ctx, -c.carLength / 2 + 3, -c.carWidth / 2 + 4, c.carLength, c.carWidth, 8);
    ctx.fill();

    // Body.
    ctx.fillStyle = car.driver.color;
    roundRect(ctx, -c.carLength / 2, -c.carWidth / 2, c.carLength, c.carWidth, 8);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Nose stripe and cockpit.
    ctx.fillStyle = car.driver.accent;
    ctx.fillRect(c.carLength / 2 - 12, -c.carWidth / 2 + 3, 6, c.carWidth - 6);
    ctx.fillStyle = '#10141a';
    roundRect(ctx, -6, -c.carWidth / 2 + 4, 16, c.carWidth - 8, 5);
    ctx.fill();
    // Rear wing.
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(-c.carLength / 2 - 2, -c.carWidth / 2 - 2, 5, c.carWidth + 4);
    // Headlights.
    ctx.fillStyle = '#fff8c2';
    ctx.fillRect(c.carLength / 2 - 2, -c.carWidth / 2 + 3, 3, 5);
    ctx.fillRect(c.carLength / 2 - 2, c.carWidth / 2 - 8, 3, 5);
    // Wheels.
    ctx.fillStyle = '#14181d';
    for (const [wx, wy] of [
      [12, -c.carWidth / 2 - 3],
      [12, c.carWidth / 2 - 3],
      [-13, -c.carWidth / 2 - 3],
      [-13, c.carWidth / 2 - 3],
    ]) {
      ctx.fillRect(wx, wy, 10, 6);
    }
    ctx.restore();

    // Name tag + player marker, unrotated.
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    const label = car.driver.name;
    const w = ctx.measureText(label).width + 10;
    roundRect(ctx, -w / 2, -44, w, 18, 9);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, 0, -31);
    if (car.driver.isPlayer) {
      ctx.fillStyle = '#ffd23e';
      ctx.beginPath();
      ctx.moveTo(0, -58);
      ctx.lineTo(-8, -48);
      ctx.lineTo(8, -48);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Boost flame.
    if (car.boost > 0) {
      ctx.save();
      ctx.translate(car.x, car.y);
      ctx.rotate(car.angle);
      const flick = 14 + Math.random() * 12;
      ctx.fillStyle = 'rgba(255, 170, 0, 0.9)';
      ctx.beginPath();
      ctx.moveTo(-c.carLength / 2 - 4, -8);
      ctx.lineTo(-c.carLength / 2 - flick, 0);
      ctx.lineTo(-c.carLength / 2 - 4, 8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(0, 229, 255, 0.85)';
      ctx.beginPath();
      ctx.moveTo(-c.carLength / 2 - 4, -4);
      ctx.lineTo(-c.carLength / 2 - flick * 0.6, 0);
      ctx.lineTo(-c.carLength / 2 - 4, 4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  drawParticles(ctx, state, dt) {
    // Drift smoke.
    for (const p of state.particles) {
      p.life -= dt;
      const a = Math.max(0, p.life / p.maxLife) * 0.5;
      ctx.fillStyle = `rgba(235,235,235,${a})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (1.6 - p.life / p.maxLife), 0, TAU);
      ctx.fill();
    }
    state.particles = state.particles.filter((p) => p.life > 0);
    // Wall scrape sparks.
    for (const s of state.sparks) {
      s.life -= dt;
      ctx.fillStyle = `rgba(255, 200, 60, ${Math.max(0, s.life / 0.3)})`;
      ctx.fillRect(s.x - 2, s.y - 2, 4, 4);
    }
    state.sparks = state.sparks.filter((s) => s.life > 0);
  }

  drawSpeedLines(ctx, dt) {
    const W = CONFIG.viewWidth;
    const H = CONFIG.viewHeight;
    if (this.speedLines.length < 14) {
      for (let i = 0; i < 4; i++) {
        this.speedLines.push({
          y: Math.random() * H,
          x: Math.random() * W,
          len: 60 + Math.random() * 120,
          speed: 900 + Math.random() * 500,
        });
      }
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    for (const line of this.speedLines) {
      line.x -= line.speed * dt;
      if (line.x < -line.len) {
        line.x = W + 40;
        line.y = Math.random() * H;
      }
      ctx.beginPath();
      ctx.moveTo(line.x, line.y);
      ctx.lineTo(line.x + line.len, line.y);
      ctx.stroke();
    }
  }

  // ---- HUD -------------------------------------------------------------

  drawHud(state) {
    const ctx = this.ctx;
    const W = CONFIG.viewWidth;
    const H = CONFIG.viewHeight;
    const player = state.cars[0];
    const c = CONFIG.colors;

    // Top bar.
    ctx.fillStyle = 'rgba(12, 16, 22, 0.78)';
    roundRect(ctx, 12, 10, W - 24, 52, 10);
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#ffd23e';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.fillText('EMBER COAST GP', 28, 30);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillText(`LAP ${Math.min(player.lap, CONFIG.lapsToWin)}/${CONFIG.lapsToWin}`, 260, 42);
    const posColor = player.place === 1 ? '#ffd23e' : '#ffffff';
    ctx.fillStyle = posColor;
    ctx.fillText(`POS ${player.place}/6`, 420, 42);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`TIME ${formatTime(state.raceTime)}`, 580, 42);
    ctx.fillStyle = '#9fd8ff';
    ctx.fillText(`BEST ${formatTime(player.bestLapTime)}`, 800, 42);
    ctx.fillStyle = player.offTrack ? '#ff5a4e' : '#7ee787';
    ctx.font = 'bold 16px system-ui, sans-serif';
    ctx.fillText(player.offTrack ? 'OFF TRACK!' : 'ON TRACK', 1010, 40);

    // Position tower (right).
    const towerX = W - 178;
    const towerY = 84;
    ctx.fillStyle = 'rgba(12, 16, 22, 0.72)';
    roundRect(ctx, towerX, towerY, 166, 30 + state.cars.length * 26, 10);
    ctx.fill();
    ctx.fillStyle = '#ffd23e';
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.fillText('POSITIONS', towerX + 12, towerY + 20);
    const ranked = [...state.cars].sort((a, b) => b.progress - a.progress);
    ranked.forEach((car, i) => {
      const y = towerY + 44 + i * 26;
      ctx.fillStyle = car.driver.color;
      ctx.fillRect(towerX + 12, y - 11, 14, 14);
      ctx.fillStyle = car.driver.isPlayer ? '#ffd23e' : '#ffffff';
      ctx.font = 'bold 14px system-ui, sans-serif';
      ctx.fillText(`${i + 1}. ${car.driver.name}`, towerX + 32, y + 1);
      if (car.finished) {
        ctx.fillStyle = '#7ee787';
        ctx.fillText('FIN', towerX + 128, y + 1);
      }
    });

    // Minimap (bottom-left).
    this.drawMinimap(state);

    // Speed readout (bottom-right).
    const kmh = speedKmh(player);
    ctx.fillStyle = 'rgba(12, 16, 22, 0.78)';
    roundRect(ctx, W - 250, H - 108, 238, 96, 12);
    ctx.fill();
    ctx.fillStyle = player.boost > 0 ? '#00e5ff' : '#ffffff';
    ctx.font = 'bold 52px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(String(kmh), W - 66, H - 48);
    ctx.fillStyle = '#9aa5b1';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.fillText('km/h', W - 24, H - 48);
    // Boost meter.
    ctx.fillStyle = '#2a313c';
    roundRect(ctx, W - 226, H - 34, 190, 12, 6);
    ctx.fill();
    ctx.fillStyle = '#00e5ff';
    roundRect(ctx, W - 226, H - 34, Math.max(8, 190 * Math.max(0, Math.min(1, player.boostMeter))), 12, 6);
    ctx.fill();
    ctx.fillStyle = '#9aa5b1';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('BOOST', W - 226, H - 42);

    // Flash messages (centre, under the top bar).
    ctx.textAlign = 'center';
    let fy = 96;
    for (const m of this.flashMessages) {
      m.ttl -= 1 / 60;
      ctx.globalAlpha = Math.max(0, Math.min(1, m.ttl));
      ctx.fillStyle = m.color;
      ctx.font = 'bold 30px system-ui, sans-serif';
      ctx.fillText(m.text, W / 2, fy);
      fy += 38;
    }
    ctx.globalAlpha = 1;
    this.flashMessages = this.flashMessages.filter((m) => m.ttl > 0);

    // Controls hint.
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.font = '13px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('Arrows / WASD drive · P pause · M mute · R restart', 16, H - 12);
  }

  drawMinimap(state) {
    const ctx = this.ctx;
    const W = CONFIG.viewWidth;
    const H = CONFIG.viewHeight;
    const mw = 220;
    const mh = 140;
    const mx = 16;
    const my = H - mh - 16;
    const sx = mw / CONFIG.worldWidth;
    const sy = mh / CONFIG.worldHeight;
    ctx.fillStyle = 'rgba(12, 16, 22, 0.72)';
    roundRect(ctx, mx - 6, my - 6, mw + 12, mh + 12, 10);
    ctx.fill();
    ctx.save();
    ctx.translate(mx, my);
    ctx.scale(sx, sy);
    ctx.strokeStyle = '#5b6470';
    ctx.lineWidth = 10;
    ctx.lineJoin = 'round';
    this.tracePath(ctx, state.track.points);
    ctx.stroke();
    ctx.strokeStyle = '#f5f5ee';
    ctx.lineWidth = 2;
    this.tracePath(ctx, state.track.points);
    ctx.stroke();
    // Start line tick.
    const p0 = state.track.points[0];
    ctx.fillStyle = '#ffd23e';
    ctx.beginPath();
    ctx.arc(p0[0], p0[1], 26, 0, TAU);
    ctx.fill();
    // Car dots.
    for (const car of state.cars) {
      ctx.fillStyle = car.driver.color;
      ctx.beginPath();
      ctx.arc(car.x, car.y, car.driver.isPlayer ? 30 : 20, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 6;
      ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = '#9aa5b1';
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('EMBER COAST', mx + 2, my + mh + 24);
  }

  // ---- screens ---------------------------------------------------------

  drawTitle(state) {
    const ctx = this.ctx;
    const W = CONFIG.viewWidth;
    const H = CONFIG.viewHeight;
    // Dim the track behind the title.
    ctx.fillStyle = 'rgba(10, 12, 20, 0.55)';
    ctx.fillRect(0, 0, W, H);
    // Sunset band.
    const grad = ctx.createLinearGradient(0, 120, 0, 420);
    grad.addColorStop(0, 'rgba(255, 106, 26, 0.0)');
    grad.addColorStop(0.5, 'rgba(255, 106, 26, 0.25)');
    grad.addColorStop(1, 'rgba(255, 210, 62, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 120, W, 300);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd23e';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.fillText('MAKE.FUN · BEST RACING GAME', W / 2, 150);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 92px system-ui, sans-serif';
    ctx.fillText('EMBER COAST', W / 2, 260);
    ctx.fillStyle = '#ff6a1a';
    ctx.font = 'bold 44px system-ui, sans-serif';
    ctx.fillText('GRAND PRIX', W / 2, 318);
    ctx.fillStyle = '#e8edf2';
    ctx.font = '20px system-ui, sans-serif';
    ctx.fillText('3 laps · 6 cars · boost pads · drift the hairpin · beat the field', W / 2, 368);

    // Start button.
    const bw = 300;
    const bh = 64;
    const bx = W / 2 - bw / 2;
    const by = 420;
    const hover = state.input && state.input.hoverIn(bx, by, bw, bh);
    ctx.fillStyle = hover ? '#ff8a3d' : '#ff6a1a';
    roundRect(ctx, bx, by, bw, bh, 12);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.fillText('START RACE', W / 2, by + 42);

    ctx.fillStyle = '#c8d0da';
    ctx.font = '17px system-ui, sans-serif';
    ctx.fillText('Arrows / WASD — drive · P — pause · M — mute · R — restart', W / 2, 540);
    ctx.fillText('Boost pads glow cyan — hit one to overtake. Off the asphalt you slow down.', W / 2, 570);
    ctx.fillText('Press ENTER or click START RACE', W / 2, 620);
    ctx.fillStyle = '#9aa5b1';
    ctx.font = '14px system-ui, sans-serif';
    ctx.fillText('An original game — no assets, no network, all code and art drawn in the browser.', W / 2, 680);
  }

  drawCountdown(state) {
    const ctx = this.ctx;
    const W = CONFIG.viewWidth;
    const H = CONFIG.viewHeight;
    const n = state.countdown;
    const label = n > 0 ? String(Math.ceil(n)) : 'GO!';
    ctx.textAlign = 'center';
    ctx.fillStyle = n > 0 ? '#ffd23e' : '#7ee787';
    ctx.font = 'bold 150px system-ui, sans-serif';
    ctx.globalAlpha = Math.min(1, n > 0 ? 1 : 1);
    // High on the screen so the grid of cars stays visible beneath it.
    ctx.fillText(label, W / 2, 300);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 24px system-ui, sans-serif';
    ctx.fillText('Get ready — the lights are out in a moment', W / 2, 360);
  }

  drawPause() {
    const ctx = this.ctx;
    const W = CONFIG.viewWidth;
    const H = CONFIG.viewHeight;
    ctx.fillStyle = 'rgba(10, 12, 20, 0.6)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 64px system-ui, sans-serif';
    ctx.fillText('PAUSED', W / 2, H / 2);
    ctx.font = '20px system-ui, sans-serif';
    ctx.fillText('Press P to resume · R to restart', W / 2, H / 2 + 48);
  }

  drawResults(state) {
    const ctx = this.ctx;
    const W = CONFIG.viewWidth;
    const H = CONFIG.viewHeight;
    const player = state.cars[0];
    ctx.fillStyle = 'rgba(10, 12, 20, 0.72)';
    ctx.fillRect(0, 0, W, H);

    const panelW = 640;
    const panelH = 520;
    const px = W / 2 - panelW / 2;
    const py = H / 2 - panelH / 2;
    ctx.fillStyle = '#141a22';
    roundRect(ctx, px, py, panelW, panelH, 16);
    ctx.fill();
    ctx.strokeStyle = '#ffd23e';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd23e';
    ctx.font = 'bold 40px system-ui, sans-serif';
    const title = player.place === 1 ? 'YOU WIN!' : `FINISHED P${player.place}`;
    ctx.fillText(title, W / 2, py + 62);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 22px system-ui, sans-serif';
    // The player's own finish time, not the clock (rivals trickle in after).
    ctx.fillText(`Total time  ${formatTime(player.finishTime ?? state.raceTime)}`, W / 2, py + 108);
    ctx.fillText(`Best lap  ${formatTime(player.bestLapTime)}`, W / 2, py + 142);
    ctx.fillText(`Top speed  ${state.topSpeedKmh} km/h`, W / 2, py + 176);

    // Final standings.
    const ranked = [...state.cars].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
    ctx.font = 'bold 19px system-ui, sans-serif';
    ranked.forEach((car, i) => {
      const y = py + 216 + i * 34;
      ctx.fillStyle = car.driver.color;
      ctx.fillRect(px + 90, y - 15, 16, 16);
      ctx.fillStyle = car.driver.isPlayer ? '#ffd23e' : '#e8edf2';
      ctx.textAlign = 'left';
      ctx.fillText(`${i + 1}. ${car.driver.name}`, px + 120, y);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#9aa5b1';
      ctx.fillText(car.finished ? formatTime(car.finishTime) : `Lap ${car.lap}`, px + panelW - 90, y);
    });

    // Restart button.
    const bw = 280;
    const bh = 56;
    const bx = W / 2 - bw / 2;
    const by = py + panelH - 76;
    const hover = state.input && state.input.hoverIn(bx, by, bw, bh);
    ctx.fillStyle = hover ? '#ff8a3d' : '#ff6a1a';
    roundRect(ctx, bx, by, bw, bh, 12);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('RACE AGAIN  (R)', W / 2, by + 37);
  }
}
