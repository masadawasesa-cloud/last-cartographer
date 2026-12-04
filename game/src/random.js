// Seeded randomness for LAST CARTOGRAPHER: one mulberry32 stream per
// purpose, plus the small value-noise field the nebula is painted from.
// Same seed, same sector, same sky — every screenshot is reproducible.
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

export function hashString(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function range(rng, min, max) {
  return min + rng() * (max - min);
}

export function pick(rng, list) {
  return list[Math.floor(rng() * list.length)];
}

export function shuffleInto(rng, list) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

// Two-dimensional value noise on a coarse lattice, smoothed so the nebula
// reads as cloud, never as static.
export function makeValueNoise(seed) {
  const perm = new Uint8Array(512);
  const rng = mulberry32(seed);
  const base = new Uint8Array(256);
  for (let i = 0; i < 256; i += 1) base[i] = i;
  for (let i = 255; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = base[i];
    base[i] = base[j];
    base[j] = tmp;
  }
  for (let i = 0; i < 512; i += 1) perm[i] = base[i & 255];
  const fade = (t) => t * t * (3 - 2 * t);
  function noise(x, y) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const a = perm[(perm[xi & 255] + yi) & 255] / 255;
    const b = perm[(perm[(xi + 1) & 255] + yi) & 255] / 255;
    const c = perm[(perm[xi & 255] + yi + 1) & 255] / 255;
    const d = perm[(perm[(xi + 1) & 255] + yi + 1) & 255] / 255;
    const u = fade(xf);
    const v = fade(yf);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  // Fractal octaves: big soft shapes first, fine grain last.
  return function fbm(x, y, octaves) {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    for (let o = 0; o < octaves; o += 1) {
      sum += amp * noise(x * freq, y * freq);
      amp *= 0.5;
      freq *= 2.03;
    }
    return sum;
  };
}
