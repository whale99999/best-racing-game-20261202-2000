// config.js — every tunable number for Ember Coast Grand Prix lives here.
// One place to balance the race: track size, car feel, AI skill, HUD text.
export const CONFIG = {
  // World and view
  worldWidth: 4200,
  worldHeight: 2800,
  viewWidth: 1280,
  viewHeight: 800,
  cameraZoom: 0.62,

  // Track
  trackHalfWidth: 95,
  trackSamples: 720,
  lapsToWin: 3,

  // Player car feel (arcade, px per second units)
  carLength: 46,
  carWidth: 24,
  maxSpeed: 560,
  accel: 300,
  brake: 520,
  reverseSpeed: 140,
  drag: 0.55,
  offTrackDrag: 2.4,
  steerRate: 2.6,
  grip: 6.5,
  driftGrip: 2.2,
  driftSmokeSpeed: 300,

  // Boost pads
  boostSpeed: 780,
  boostDuration: 1.1,
  boostPadLength: 130,

  // Collisions
  carRadius: 26,
  wallScrapeSlow: 0.55,

  // Race
  countdownSeconds: 3,
  rivalCount: 5,
  rubberBand: 0.06,

  // Speed readout: px/s -> km/h shown on the HUD
  kmhFactor: 0.46,

  // Colours
  colors: {
    grass: '#3f9e4d',
    grassDark: '#378f45',
    sand: '#e8d28a',
    asphalt: '#3a3f47',
    asphaltEdge: '#2c3038',
    curbRed: '#d8443c',
    curbWhite: '#f2f2ea',
    lineWhite: '#f5f5ee',
    lineYellow: '#f7c948',
    gantry: '#20242b',
    player: '#ff6a1a',
  },
};

// The six cars on the grid. Names and colours are original.
export const DRIVERS = [
  { name: 'YOU', color: '#ff6a1a', accent: '#ffd23e', skill: 1.0, isPlayer: true },
  { name: 'Vex', color: '#2f7bff', accent: '#bfe0ff', skill: 0.985 },
  { name: 'Mira', color: '#e83e8c', accent: '#ffc2dd', skill: 0.97 },
  { name: 'Juno', color: '#22c55e', accent: '#c8f7d4', skill: 0.955 },
  { name: 'Kip', color: '#a855f7', accent: '#e3c8ff', skill: 0.94 },
  { name: 'Sable', color: '#f5c518', accent: '#fff3b0', skill: 0.925 },
];

// Control points of the Ember Coast circuit, in world coordinates.
// The loop runs clockwise: a long start straight, a fast right-hander,
// S-curves across the top, a tight hairpin on the left, then home.
export const TRACK_CONTROL_POINTS = [
  [620, 2210],
  [1500, 2210],
  [2500, 2210],
  [3300, 2190],
  [3720, 1980],
  [3830, 1520],
  [3680, 1080],
  [3300, 830],
  [2850, 760],
  [2520, 980],
  [2150, 700],
  [1650, 620],
  [1120, 720],
  [760, 1050],
  [560, 1480],
  [500, 1850],
  [540, 2100],
];

// Boost pads, as fractions of one lap length along the centreline.
export const BOOST_PAD_FRACTIONS = [0.18, 0.47, 0.72, 0.9];
