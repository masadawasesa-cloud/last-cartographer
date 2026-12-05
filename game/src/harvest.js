// Scan, harvest beam and pay. The scan card shows the world's real value,
// contents and channel time; the pay on completion is value x depth, the
// same arithmetic the HUD banner prints.
import { SCAN_RADIUS, HARVEST_RADIUS, SHIP } from './config.js';
import { distanceTo } from './flight.js';
import { worldCard } from './worlds.js';
import { payForDepth, chargeDiveDrive, depthMultiplier } from './dive.js';
import { recordDiscovery, recordFound, recordPaid } from './log.js';

export function createHarvest() {
  return {
    target: null, // the world the scan card is open on
    cardOpenSec: 0,
    channelWorld: null, // the world the beam is working on
    channelProgress: 0, // 0..1 of the channel
    floatingPays: [], // {x, y, text, life} numbers that drift upward
  };
}

export function nearestWorldInRange(ship, worlds, radius) {
  let best = null;
  let bestDist = Infinity;
  for (const world of worlds) {
    if (world.state === 'taken' || world.state === 'lit') continue;
    const d = distanceTo(ship, world.x, world.y);
    if (d <= radius && d < bestDist) {
      best = world;
      bestDist = d;
    }
  }
  return best;
}

// E: open the card for the nearest world in scan range. Costs fuel, and
// the card only ever shows that world's own numbers.
export function scanNearestWorld(harvest, ship, worlds, log) {
  if (ship.fuel < SHIP.fuelScanCost) return null;
  const world = nearestWorldInRange(ship, worlds, SCAN_RADIUS);
  if (!world) return null;
  ship.fuel = Math.max(0, ship.fuel - SHIP.fuelScanCost);
  if (world.state === 'unvisited') world.state = 'scanned';
  harvest.target = world;
  harvest.cardOpenSec = 0;
  recordDiscovery(log, `SCANNING ${world.name.toUpperCase()}...`, 'info');
  return worldCard(world);
}

// Hold F inside harvest range: the beam channels. The ship must sit still
// enough to keep the beam on — the wave keeps coming while it does.
export function channelHarvestBeam(harvest, ship, dt, holding, worlds, dive, log, run) {
  if (!holding) {
    harvest.channelWorld = null;
    harvest.channelProgress = 0;
    return null;
  }
  const world = nearestWorldInRange(ship, worlds, HARVEST_RADIUS);
  if (!world) {
    harvest.channelWorld = null;
    harvest.channelProgress = 0;
    return null;
  }
  if (harvest.channelWorld !== world) {
    harvest.channelWorld = world;
    harvest.channelProgress = 0;
  }
  harvest.channelProgress += dt / world.harvestSeconds;
  if (harvest.channelProgress >= 1) {
    return completeHarvest(harvest, world, dive, log, run, ship);
  }
  return null;
}

// The harvest completes: souls and relics come aboard, the world lights up
// on the map, the dive drive charges once, and the pay is value x depth.
// A forge world's fuel cache goes straight into the tank.
export function completeHarvest(harvest, world, dive, log, run, ship) {
  const pay = payForDepth(world.value, dive);
  world.state = 'lit';
  harvest.channelWorld = null;
  harvest.channelProgress = 0;
  run.worldsLit += 1;
  run.soulsSaved += world.souls;
  run.artifactsFound += world.artifacts;
  run.runTotal += pay;
  run.lastPay = pay;
  run.lastPayWorld = world.name;
  if (world.fuelCache > 0) {
    run.fuelRecovered += world.fuelCache;
    ship.fuel = Math.min(SHIP.fuelMax, ship.fuel + world.fuelCache);
  }
  chargeDiveDrive(dive);
  recordPaid(log, world.name, pay, depthMultiplier(dive));
  recordFound(log, world.discovery);
  // The pay number anchors at the beam's contact point — the
  // world's rim toward the ship — not the centre, so it rises from
  // the edge the beam actually struck. The rim direction is stored
  // here; the renderer turns it into the exact screen anchor with
  // the disc's rendered radius (its own table).
  const rdx = ship.x - world.x;
  const rdy = ship.y - world.y;
  const rdl = Math.hypot(rdx, rdy);
  harvest.floatingPays.push({
    x: world.x, y: world.y,
    text: `+${pay.toLocaleString('en-US')}`,
    life: 2.2,
    world,
    rimX: rdl > 0 ? rdx / rdl : 0,
    rimY: rdl > 0 ? rdy / rdl : -1,
  });
  return { world, pay };
}

export function updateFloatingPays(harvest, dt) {
  for (const fp of harvest.floatingPays) fp.life -= dt;
  harvest.floatingPays = harvest.floatingPays.filter((fp) => fp.life > 0);
}

export function createRunTotals() {
  return {
    worldsLit: 0,
    soulsSaved: 0,
    artifactsFound: 0,
    runTotal: 0,
    fuelRecovered: 0,
    lastPay: 0,
    lastPayWorld: '',
  };
}
