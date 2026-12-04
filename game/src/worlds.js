// The six world types. Silhouette first, colour second: each type is told
// apart by its outline before its hue is ever read.
export const WORLD_TYPES = {
  ocean: {
    key: 'ocean', label: 'OCEAN WORLD', silhouette: 'smooth',
    sea: '#1d6fb8', deep: '#0a2f5e', land: '#7fd4c1', cloud: '#dfeef5',
    souls: [9000, 16000], artifacts: [0, 1], fuel: [0, 0],
    blurb: 'Living seas under thin ice. Souls crowd the shore cities.',
  },
  archive: {
    key: 'archive', label: 'ARCHIVE WORLD', silhouette: 'ringed',
    sea: '#c9962e', deep: '#5e3d08', land: '#f4d47c', cloud: '#fff3c4',
    souls: [1500, 5000], artifacts: [2, 4], fuel: [0, 0],
    blurb: 'A vault-world. Its libraries outlived the people who built them.',
  },
  ember: {
    key: 'ember', label: 'EMBER WORLD', silhouette: 'cracked',
    sea: '#c33d12', deep: '#3d0d02', land: '#ff9a3c', cloud: '#ffb37a',
    souls: [500, 3000], artifacts: [0, 2], fuel: [0, 0],
    blurb: 'Cooling lava plains, rich in ore. Few souls left to save.',
  },
  garden: {
    key: 'garden', label: 'GARDEN WORLD', silhouette: 'continents',
    sea: '#2e8b57', deep: '#0d3d24', land: '#a8d94e', cloud: '#e8f7d0',
    souls: [6000, 12000], artifacts: [1, 2], fuel: [0, 0],
    blurb: 'Terraced gardens and seed vaults. Souls and relics together.',
  },
  tomb: {
    key: 'tomb', label: 'TOMB WORLD', silhouette: 'cratered',
    sea: '#8a8f98', deep: '#2c2f36', land: '#c9ced6', cloud: '#e8e8e8',
    souls: [0, 800], artifacts: [2, 5], fuel: [0, 0],
    blurb: 'A dead world of monuments. Almost no souls — rare relics only.',
  },
  forge: {
    key: 'forge', label: 'FORGE WORLD', silhouette: 'spiked',
    sea: '#a31621', deep: '#3d060a', land: '#ff5a3c', cloud: '#ffc46b',
    souls: [1000, 4000], artifacts: [0, 1], fuel: [18, 34],
    blurb: 'Fuel refineries burn on the night side. Fill the tanks here.',
  },
};

export const WORLD_TYPE_KEYS = ['ocean', 'archive', 'ember', 'garden', 'tomb', 'forge'];

// The scan card: value, contents and channel time for one world, exactly
// what the harvest will pay. Nothing on the card is ever a guess.
export function worldCard(world) {
  const type = WORLD_TYPES[world.type];
  return {
    name: world.name,
    typeLabel: type.label,
    ringLabel: world.ring,
    value: world.value,
    souls: world.souls,
    artifacts: world.artifacts,
    fuel: world.fuelCache,
    harvestSeconds: world.harvestSeconds,
    discovery: world.discovery,
    blurb: type.blurb,
  };
}
