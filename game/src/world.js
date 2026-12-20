// Aurora Freight — the seeded arctic world.
// Everything here is deterministic: the same seed always grows the same
// tundra, the same frozen lakes, the same pine stands and the same
// research stations, so a screenshot pose and a player's run agree.

/** Small fast PRNG (mulberry32). One stream per purpose keeps layout stable. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer lattice hash -> [0,1). The backbone of the value noise below. */
function hash2(ix, iz, seed) {
  let h = (ix * 374761393 + iz * 668265263 + seed * 974634211) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const smooth = (t) => t * t * (3 - 2 * t);

/** Bilinear value noise at world scale `cell` metres. */
export function noise(x, z, cell, seed) {
  const gx = x / cell, gz = z / cell;
  const ix = Math.floor(gx), iz = Math.floor(gz);
  const fx = smooth(gx - ix), fz = smooth(gz - iz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}

// The home ice strip: a flat, groomed rectangle the height field respects.
export const RUNWAY = { x: 0, z: 0, heading: 0, length: 900, width: 64 };
// Frozen lakes: flat pale discs pressed into the tundra.
export const LAKES = [
  { x: -1500, z: 2100, r: 620 }, { x: 1900, z: 900, r: 480 },
  { x: 900, z: -2600, r: 700 }, { x: -2400, z: -1400, r: 540 },
  { x: 3200, z: 3400, r: 800 }, { x: -3600, z: 3600, r: 660 },
];

/**
 * Terrain height in metres. Gentle tundra rolls, a mountain rim far out,
 * lakes and the runway flattened smooth. Cheap enough to sample per-vertex.
 */
export function terrainHeight(x, z) {
  const d = Math.hypot(x, z);
  let h = noise(x, z, 900, 11) * 46 + noise(x, z, 320, 23) * 16 + noise(x, z, 110, 37) * 4 - 26;
  // Mountain rim: rises beyond ~4.2 km so the horizon always has teeth.
  const rim = Math.max(0, (d - 4200) / 2600);
  h += rim * rim * (520 + noise(x, z, 1400, 51) * 620);
  // Lakes sit low and dead flat, with a soft shoreline blend.
  for (const lake of LAKES) {
    const ld = Math.hypot(x - lake.x, z - lake.z);
    if (ld < lake.r * 1.35) {
      const t = smooth(Math.min(1, Math.max(0, (ld - lake.r * 0.82) / (lake.r * 0.53))));
      h = -14 * (1 - t) + h * t;
    }
  }
  // Runway apron: flatten a generous pad around the strip.
  const rx = Math.abs(x - RUNWAY.x), rz = Math.abs(z - RUNWAY.z);
  const pad = Math.max(rx / 240, rz / 760);
  if (pad < 1.6) {
    const t = smooth(Math.min(1, Math.max(0, (pad - 0.72) / 0.88)));
    h = 0 * (1 - t) + h * t;
  }
  return h;
}

/** What the ground is made of at (x,z): drives colour and tree planting. */
export function groundKind(x, z, h) {
  for (const lake of LAKES) {
    if (Math.hypot(x - lake.x, z - lake.z) < lake.r * 0.94) return 'ice';
  }
  if (Math.abs(x) < 46 && Math.abs(z) < 500) return 'strip';
  const forest = noise(x, z, 620, 71);
  if (forest > 0.56 && h > -12 && h < 90) return 'forest';
  if (h > 190) return 'rock';
  return 'snow';
}

/** Research stations: huts with lit windows, a mast, a blinking beacon. */
export const STATIONS = [
  { name: 'Kittiwake Hut', x: -1250, z: 1750, rot: 0.5 },
  { name: 'Sable Point', x: 1650, z: 1250, rot: -0.9 },
  { name: 'Vostok Annex', x: 1050, z: -2150, rot: 2.2 },
  { name: 'Maren Camp', x: -2050, z: -1050, rot: 1.4 },
];

/** Beacon rings for mission 1, threaded in order over the tundra. */
export const RINGS = [
  { x: 0, y: 150, z: 950 }, { x: -520, y: 185, z: 1750 },
  { x: -1250, y: 230, z: 2350 }, { x: -1750, y: 265, z: 1500 },
  { x: -1400, y: 300, z: 450 }, { x: -650, y: 275, z: -350 },
  { x: 250, y: 235, z: -950 }, { x: 700, y: 190, z: -1750 },
];

/** Pine trees, pre-planted once: positions only where the forest noise says so. */
export function plantTrees() {
  const rand = rng(20261220);
  const trees = [];
  for (let i = 0; i < 5200 && trees.length < 2400; i++) {
    const x = (rand() - 0.5) * 7600, z = (rand() - 0.5) * 7600;
    const h = terrainHeight(x, z);
    if (groundKind(x, z, h) !== 'forest') continue;
    if (Math.abs(x) < 130 && Math.abs(z) < 620) continue; // keep the strip clear
    trees.push({ x, z, h, s: 0.75 + rand() * 0.9, lean: (rand() - 0.5) * 0.06 });
  }
  return trees;
}

/** Stars on the celestial dome: direction, size, twinkle phase. */
export function makeStars() {
  const rand = rng(777);
  const stars = [];
  for (let i = 0; i < 420; i++) {
    const az = rand() * Math.PI * 2;
    const el = Math.asin(rand() * 0.98 + 0.02);
    stars.push({ az, el, r: 0.6 + rand() * 1.5, tw: rand() * Math.PI * 2 });
  }
  return stars;
}
