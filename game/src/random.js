// random.js — small seeded RNG so every staged screenshot and every
// simulated race is byte-for-byte reproducible from its seed.
// mulberry32: fast, deterministic, good enough for decoration and AI jitter.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Pick a value in [min, max) from a seeded stream.
export function range(rng, min, max) {
  return min + rng() * (max - min);
}

// Pick one element of an array from a seeded stream.
export function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length) % arr.length];
}

// Deterministic shuffle (Fisher-Yates) driven by a seeded stream.
export function shuffle(rng, arr) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}
