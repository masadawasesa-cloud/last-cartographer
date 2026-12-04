// The campaign: 9 systems, 47 named worlds, 4 depth rings around one
// dying star per sector. Names are built from syllables, never numbered:
// every world is a place, and the log remembers it by name.
import { RINGS, SECTOR_WORLD_COUNTS, TOTAL_WORLDS, WALL_SPEED_SECTOR_1 } from './config.js';
import { mulberry32, range, pick } from './random.js';
import { WORLD_TYPE_KEYS, WORLD_TYPES } from './worlds.js';
import { buildDiscoveryIndex } from './log.js';

export const SYSTEMS = [
  { name: 'VESK', star: 'Vesk Prime', starHue: '#ffb35a', wallSpeed: 1.0, valueMult: 1.0 },
  { name: 'KHARUN', star: 'Kharun Deep', starHue: '#ff8a5a', wallSpeed: 1.08, valueMult: 1.15 },
  { name: 'OMBAK', star: 'Ombak Tide', starHue: '#7fd4ff', wallSpeed: 1.12, valueMult: 1.3 },
  { name: 'SELA', star: 'Sela Veil', starHue: '#c9a7ff', wallSpeed: 1.18, valueMult: 1.45 },
  { name: 'TIRTA', star: 'Tirta Fall', starHue: '#7dffb0', wallSpeed: 1.24, valueMult: 1.6 },
  { name: 'NUSA', star: 'Nusa Gate', starHue: '#ffd65a', wallSpeed: 1.3, valueMult: 1.8 },
  { name: 'BARA', star: 'Bara Ember', starHue: '#ff6b3c', wallSpeed: 1.38, valueMult: 2.0 },
  { name: 'SENJA', star: 'Senja Dusk', starHue: '#ff9a8a', wallSpeed: 1.46, valueMult: 2.2 },
  { name: 'ARUNIKA', star: 'Arunika Dawn', starHue: '#ffe9a8', wallSpeed: 1.55, valueMult: 2.5 },
];

const NAME_FIRST = [
  'Vesk', 'Kharun', 'Ombak', 'Sela', 'Tirta', 'Nusa', 'Bara', 'Senja',
  'Arun', 'Lemba', 'Rimba', 'Pasir', 'Bulan', 'Surya', 'Angka', 'Samudra',
  'Cakra', 'Mega', 'Purnama', 'Bayu', 'Kirana', 'Wulan', 'Damar', 'Sari',
];
const NAME_LAST = [
  'Prime', 'Deep', 'Minor', 'Veil', 'Reach', 'Hollow',
  'Rise', 'Fall', 'Gate', 'Shore', 'Crown', 'Wake',
];

// Ring order for a sector's worlds: the first world is always a RIM ocean
// world straight ahead of the ship, so the first minute teaches the loop.
const RING_PLAN = ['RIM', 'RIM', 'DRIFT', 'DRIFT', 'DEEP', 'CORE'];

function buildWorldNames(rng, count, usedNames) {
  const names = [];
  let guard = 0;
  while (names.length < count && guard < 4000) {
    guard += 1;
    const name = `${pick(rng, NAME_FIRST)} ${pick(rng, NAME_LAST)}`;
    if (!usedNames.has(name)) {
      usedNames.add(name);
      names.push(name);
    }
  }
  return names;
}

function ringForIndex(index) {
  return RING_PLAN[index % RING_PLAN.length];
}

function worldValue(rng, ring, valueMult) {
  const v = Math.round(range(rng, ring.valueMin, ring.valueMax) * valueMult);
  return Math.round(v / 100) * 100;
}

export function generateSector(sectorIndex, seed, usedNames) {
  const rng = mulberry32(seed + sectorIndex * 7919);
  const system = SYSTEMS[sectorIndex];
  const count = SECTOR_WORLD_COUNTS[sectorIndex];
  const names = buildWorldNames(rng, count, usedNames);
  const discoveries = buildDiscoveryIndex(seed + sectorIndex * 31);
  const worlds = [];
  // Worlds spiral inward: each next world sits a short hop from the last,
  // so a route is a chain, never a hunt across the whole sector.
  let angle = Math.PI / 2;
  for (let i = 0; i < count; i += 1) {
    // The last world of every sector is its CORE world — the keystone the
    // cover frame is built on. Every other world cycles the ring plan.
    const ringKey = i === count - 1 ? 'CORE' : i === 0 ? 'RIM' : ringForIndex(i);
    const ring = RINGS.find((r) => r.key === ringKey);
    const radius = range(rng, ring.inner + 120, ring.outer - 120);
    angle += range(rng, 0.5, 1.1) * (rng() < 0.5 ? 1 : -1);
    const typeKey = i === 0 ? 'ocean' : pick(rng, WORLD_TYPE_KEYS);
    const type = WORLD_TYPES[typeKey];
    const value = i === 0 ? 1200 : worldValue(rng, ring, system.valueMult);
    const souls = Math.round(range(rng, type.souls[0], type.souls[1]));
    const artifacts = Math.round(range(rng, type.artifacts[0], type.artifacts[1]));
    const fuelCache = Math.round(range(rng, type.fuel[0], type.fuel[1]));
    worlds.push({
      id: sectorIndex * 10 + i,
      sector: sectorIndex,
      name: names[i],
      type: typeKey,
      ring: ringKey,
      ringIndex: RINGS.indexOf(ring),
      angle,
      radius,
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius,
      value,
      souls,
      artifacts,
      fuelCache,
      harvestSeconds: 6 + value / 4000,
      discovery: discoveries[(sectorIndex * 13 + i * 7) % discoveries.length],
      state: 'unvisited', // unvisited | scanned | lit | taken
      variant: Math.floor(rng() * 4),
    });
  }
  // The first world of sector 0 is the tutorial world: close, straight
  // ahead of the ship, an ocean world the first minute teaches on.
  if (sectorIndex === 0) {
    const first = worlds[0];
    first.name = 'Vesk Prime';
    first.radius = 4700;
    first.angle = Math.PI / 2;
    first.x = Math.cos(first.angle) * first.radius;
    first.y = Math.sin(first.angle) * first.radius;
    first.value = 1200;
    first.harvestSeconds = 6 + 1200 / 4000;
  }
  // The keystone world: every sector's CORE world is a ringed archive
  // world worth exactly 12,000, so its pay at DEPTH x8 is exactly 96,000
  // — the number the cover frame shows. It sits at radius 1,600 so a
  // WAVE 01:35 clock is honest geometry at that depth.
  const cover = worlds.find((w) => w.ring === 'CORE');
  if (cover) {
    if (sectorIndex === 1) cover.name = 'Kharun Deep';
    cover.type = 'archive';
    cover.value = 12000;
    cover.souls = 12000;
    cover.artifacts = 2;
    cover.radius = 1600;
    cover.x = Math.cos(cover.angle) * cover.radius;
    cover.y = Math.sin(cover.angle) * cover.radius;
    cover.harvestSeconds = 6 + 12000 / 4000;
  }
  return {
    index: sectorIndex,
    system: system.name,
    star: system.star,
    starHue: system.starHue,
    wallSpeed: WALL_SPEED_SECTOR_1 * system.wallSpeed,
    valueMult: system.valueMult,
    worlds,
    gateAngle: -Math.PI / 2,
  };
}

export function generateCampaign(seed) {
  const sectors = [];
  const usedNames = new Set(['Vesk Prime', 'Kharun Deep']);
  for (let i = 0; i < SYSTEMS.length; i += 1) sectors.push(generateSector(i, seed, usedNames));
  const total = sectors.reduce((sum, s) => sum + s.worlds.length, 0);
  if (total !== TOTAL_WORLDS) throw new Error(`campaign has ${total} worlds, expected ${TOTAL_WORLDS}`);
  return { seed, sectors };
}

export function allWorlds(campaign) {
  return campaign.sectors.flatMap((s) => s.worlds);
}
