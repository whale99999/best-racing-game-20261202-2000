// track.js — the Ember Coast circuit: a closed Catmull-Rom loop sampled
// into a dense centreline, with distance, curvature, boost pads and
// seeded scenery (palms, grandstands, sand runoff) placed around it.
import { CONFIG, TRACK_CONTROL_POINTS, BOOST_PAD_FRACTIONS } from './config.js';
import { mulberry32, range } from './random.js';

// One point on a Catmull-Rom segment between p1 and p2.
function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

// Sample the closed loop into CONFIG.trackSamples evenly spaced points.
function sampleCentreline() {
  const pts = TRACK_CONTROL_POINTS;
  const n = pts.length;
  const raw = [];
  const perSegment = Math.max(4, Math.floor(CONFIG.trackSamples / n));
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    for (let s = 0; s < perSegment; s++) {
      raw.push(catmullRom(p0, p1, p2, p3, s / perSegment));
    }
  }
  // Resample by arc length so every sample is the same distance apart.
  const cum = [0];
  for (let i = 1; i <= raw.length; i++) {
    const a = raw[i - 1];
    const b = raw[i % raw.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = cum[raw.length];
  const step = total / CONFIG.trackSamples;
  const out = [];
  let seg = 0;
  for (let i = 0; i < CONFIG.trackSamples; i++) {
    const target = i * step;
    while (seg < raw.length - 1 && cum[seg + 1] < target) seg++;
    const a = raw[seg];
    const b = raw[(seg + 1) % raw.length];
    const segLen = cum[seg + 1] - cum[seg] || 1;
    const f = (target - cum[seg]) / segLen;
    out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  }
  return { points: out, length: total };
}

export class Track {
  constructor(seed = 1) {
    const { points, length } = sampleCentreline();
    this.points = points;
    this.count = points.length;
    this.length = length;
    this.sampleLength = length / this.count;

    // Heading (tangent angle) and curvature at every sample.
    this.heading = new Float64Array(this.count);
    this.curvature = new Float64Array(this.count);
    for (let i = 0; i < this.count; i++) {
      const a = points[(i - 1 + this.count) % this.count];
      const b = points[(i + 1) % this.count];
      this.heading[i] = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const h0 = this.heading[(i - 1 + this.count) % this.count];
      const h1 = this.heading[(i + 1) % this.count];
      let dh = h1 - h0;
      while (dh > Math.PI) dh -= 2 * Math.PI;
      while (dh < -Math.PI) dh += 2 * Math.PI;
      this.curvature[i] = dh / (2 * this.sampleLength);
    }

    // Boost pads: centreline distance + world position + heading.
    this.boostPads = BOOST_PAD_FRACTIONS.map((f) => {
      const s = f * this.length;
      const i = this.indexAt(s);
      return { s, x: points[i][0], y: points[i][1], angle: this.heading[i] };
    });

    this.buildScenery(seed);
  }

  // ---- queries ---------------------------------------------------------

  indexAt(s) {
    const wrapped = ((s % this.length) + this.length) % this.length;
    return Math.floor(wrapped / this.sampleLength) % this.count;
  }

  pointAt(s) {
    return this.points[this.indexAt(s)];
  }

  headingAt(s) {
    return this.heading[this.indexAt(s)];
  }

  curvatureAt(s) {
    return this.curvature[this.indexAt(s)];
  }

  // Target speed for an AI driver at distance s: slow for tight corners.
  cornerSpeedAt(s) {
    const k = Math.abs(this.curvatureAt(s));
    // Gentle corner: full speed. Hairpin: crawl.
    const t = Math.min(1, k * 900);
    return 560 - 330 * t * t;
  }

  // Nearest sample to a world point. Coarse scan then local refine.
  nearest(x, y) {
    let best = 0;
    let bestD = Infinity;
    const stride = 8;
    for (let i = 0; i < this.count; i += stride) {
      const dx = this.points[i][0] - x;
      const dy = this.points[i][1] - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    for (let off = -stride; off <= stride; off++) {
      const i = (best + off + this.count) % this.count;
      const dx = this.points[i][0] - x;
      const dy = this.points[i][1] - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    const p = this.points[best];
    const dx = x - p[0];
    const dy = y - p[1];
    const nx = Math.cos(this.heading[best] + Math.PI / 2);
    const ny = Math.sin(this.heading[best] + Math.PI / 2);
    return {
      index: best,
      s: best * this.sampleLength,
      lateral: dx * nx + dy * ny, // signed: + = left of travel direction
      dist: Math.sqrt(bestD),
    };
  }

  // Is a world point on the asphalt?
  isOnTrack(x, y) {
    return this.nearest(x, y).dist <= CONFIG.trackHalfWidth;
  }

  // ---- scenery ---------------------------------------------------------

  buildScenery(seed) {
    const rng = mulberry32(seed * 7919 + 13);
    this.palms = [];
    this.sandPatches = [];
    // Palms: seeded outside the asphalt, denser near the coast (top edge).
    for (let i = 0; i < 260; i++) {
      const s = rng() * this.length;
      const side = rng() < 0.5 ? -1 : 1;
      const off = CONFIG.trackHalfWidth + range(rng, 30, 320);
      const p = this.pointAt(s);
      const h = this.headingAt(s);
      const nx = Math.cos(h + Math.PI / 2) * side;
      const ny = Math.sin(h + Math.PI / 2) * side;
      const x = p[0] + nx * off;
      const y = p[1] + ny * off;
      if (x < 40 || y < 40 || x > CONFIG.worldWidth - 40 || y > CONFIG.worldHeight - 40) continue;
      // Keep palms off the start straight's grandstand strip.
      if (y > 2050 && y < 2380 && x > 500 && x < 3400) continue;
      this.palms.push({
        x,
        y,
        r: range(rng, 9, 15),
        lean: range(rng, -0.35, 0.35),
        phase: rng() * Math.PI * 2,
      });
    }
    // Sand runoff patches hugging the outside of the two tightest corners.
    for (let i = 0; i < 14; i++) {
      const s = range(rng, 0, this.length);
      const p = this.pointAt(s);
      this.sandPatches.push({
        x: p[0] + range(rng, -260, 260),
        y: p[1] + range(rng, -260, 260),
        rx: range(rng, 60, 170),
        ry: range(rng, 40, 110),
        rot: rng() * Math.PI,
      });
    }
    // Grandstands along the start/finish straight (south side).
    this.grandstands = [
      { x: 900, y: 2370, w: 420, h: 46 },
      { x: 1500, y: 2370, w: 420, h: 46 },
      { x: 2100, y: 2370, w: 420, h: 46 },
      { x: 2700, y: 2370, w: 420, h: 46 },
    ];
  }
}
