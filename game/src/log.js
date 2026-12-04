// The discovery log: 120 named findings, one line each, and the running
// record the HUD prints. A name that appears on a card is the name that
// lands in the log and in the index — the three never disagree.
import { TOTAL_DISCOVERIES } from './config.js';

const RELICS = [
  'The Drowned Bell', 'The Glass Orchard', 'A Library That Breathes',
  'The Silent Choir', 'The Ember Atlas', 'The Tide Engine',
  'The Hollow Crown', 'The Star Loom', 'The Salt Cathedral',
  'The Iron Garden', 'The Clockwork Reef', 'The Paper Sea',
  'The Bone Observatory', 'The Velvet Mine', 'The Amber Court',
  'The Winter Signal', 'The Copper Psalm', 'The Hollow Anthem',
  'The Stone Garden', 'The Lantern Archive',
];
const HOMES = [
  'of Vesk', 'of Kharun', 'of the Ninth Tide', 'beneath the Ash Sea',
  'from the First Cartographers', 'of the Long Night',
];

// Exactly 120 unique names: 20 relics x 6 homes, shuffled by seed.
export function buildDiscoveryIndex(seed) {
  const names = [];
  for (const relic of RELICS) {
    for (const home of HOMES) names.push(`${relic} ${home}`);
  }
  // Deterministic shuffle so the index reads differently per campaign.
  let a = (seed ^ 0x9e3779b9) >>> 0;
  for (let i = names.length - 1; i > 0; i -= 1) {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    const j = ((t ^ (t >>> 14)) >>> 0) % (i + 1);
    const tmp = names[i];
    names[i] = names[j];
    names[j] = tmp;
  }
  return names.slice(0, TOTAL_DISCOVERIES);
}

export function createDiscoveryLog() {
  return { lines: [], found: 0 };
}

export function recordDiscovery(log, text, tone) {
  log.lines.push({ text, tone: tone || 'info' });
  if (log.lines.length > 40) log.lines.shift();
  return log.lines[log.lines.length - 1];
}

export function recordFound(log, discoveryName) {
  log.found += 1;
  return recordDiscovery(log, `DISCOVERY ${log.found}/${TOTAL_DISCOVERIES} — ${discoveryName}`, 'gold');
}

export function recordTaken(log, worldName) {
  return recordDiscovery(log, `WAVE HAS TAKEN ${worldName}`, 'danger');
}

export function recordPaid(log, worldName, pay, depthMult) {
  return recordDiscovery(log, `${worldName} LIT — +${pay.toLocaleString('en-US')} (x${depthMult})`, 'gold');
}

export function lastLogLines(log, count) {
  return log.lines.slice(-count);
}
