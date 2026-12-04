// Core loop for LAST CARTOGRAPHER: one state machine, one fixed step.
// Pure logic — no DOM, no canvas — so the same step runs in the browser,
// in the screenshot stager and in a Node test harness.
import {
  STEP, SHIP, SCAN_RADIUS, HARVEST_RADIUS, GATE_RADIUS, SECTOR_RADIUS,
} from './config.js';
import { generateCampaign } from './sector.js';
import { createShip, applyThrust, steerShip, updateShipDrift, distanceTo, angleTo, angleDifference, shipSpeed } from './flight.js';
import { createWall, expandSupernovaWall, waveCountdownFor, swallowWorlds, shipRadiusFromStar } from './wave.js';
import { createDive, diveDeeper, canDive, depthMultiplier } from './dive.js';
import { createHarvest, scanNearestWorld, channelHarvestBeam, createRunTotals, nearestWorldInRange } from './harvest.js';
import { createDiscoveryLog, recordDiscovery } from './log.js';
import { playScanPing, playHarvestTone, playDiveChord, playWorldTaken, playEscapeFanfare, playDeathSting, setEngineHum } from './audio.js';

export const SCREENS = ['title', 'play', 'map', 'paused', 'recap', 'died', 'campaign'];

export function createGame(seed) {
  const campaign = generateCampaign(seed);
  const game = {
    seed,
    campaign,
    sectorIndex: 0,
    sector: campaign.sectors[0],
    ship: null,
    wall: null,
    dive: null,
    harvest: null,
    log: createDiscoveryLog(),
    run: createRunTotals(),
    campaignLit: 0,
    campaignTotal: 0,
    screen: 'title',
    deathCause: '',
    timeSec: 0,
    shotMode: null,
  };
  resetSectorRun(game);
  return game;
}

// Fresh ship, wall, dive drive and run totals for the current sector.
// The campaign log and the lit counter survive across sectors.
export function resetSectorRun(game) {
  const sector = game.sector;
  const startRadius = SECTOR_RADIUS - 200;
  const startAngle = Math.PI / 2;
  game.ship = createShip(
    Math.cos(startAngle) * startRadius,
    Math.sin(startAngle) * startRadius,
    -Math.PI / 2, // nose toward the star — and toward Vesk Prime
  );
  game.wall = createWall(sector.wallSpeed);
  game.dive = createDive();
  game.harvest = createHarvest();
  game.run = createRunTotals();
  game.deathCause = '';
}

export function campaignLitCount(game) {
  return game.campaign.sectors.reduce(
    (sum, s) => sum + s.worlds.filter((w) => w.state === 'lit').length,
    0,
  );
}

function gatePosition(game) {
  return {
    x: Math.cos(game.sector.gateAngle) * GATE_RADIUS,
    y: Math.sin(game.sector.gateAngle) * GATE_RADIUS,
  };
}

function die(game, cause) {
  game.screen = 'died';
  game.deathCause = cause;
  game.run.runTotal = Math.floor(game.run.runTotal / 2); // half the run score is lost
  playDeathSting();
}

function escapeSector(game) {
  game.campaignTotal += game.run.runTotal;
  playEscapeFanfare();
  if (campaignLitCount(game) >= 47) {
    game.screen = 'campaign';
    return;
  }
  game.screen = 'recap';
}

function advanceSector(game) {
  game.sectorIndex += 1;
  game.sector = game.campaign.sectors[game.sectorIndex];
  resetSectorRun(game);
  recordDiscovery(game.log, `ENTERING ${game.sector.system} — ${game.sector.star.toUpperCase()}`, 'info');
  game.screen = 'play';
}

// One fixed step of the game. `input` is {keys, scan, dive, map, pause,
// confirm} where the one-shot flags are already edge-triggered.
export function stepGame(game, input, dt) {
  const step = dt || STEP;
  game.timeSec += step;

  if (game.screen === 'title') {
    if (input.confirm) {
      game.screen = 'play';
      recordDiscovery(game.log, 'LC-47 PETA — CHART IT BEFORE IT BURNS', 'info');
    }
    return;
  }
  if (game.screen === 'paused') {
    if (input.pause) game.screen = 'play';
    return;
  }
  if (game.screen === 'map') {
    if (input.map) game.screen = 'play';
    // The game keeps running under the map: the wave does not wait.
    stepPlay(game, { keys: { thrust: false, brake: false, left: false, right: false, harvest: false }, scan: false, dive: false, map: false, pause: false, confirm: false }, step);
    return;
  }
  if (game.screen === 'recap') {
    if (input.confirm) {
      if (game.sectorIndex + 1 < game.campaign.sectors.length) advanceSector(game);
      else game.screen = 'campaign';
    }
    return;
  }
  if (game.screen === 'died') {
    if (input.confirm) {
      // The campaign ends on death: a fresh chart, same seed.
      const fresh = createGame(game.seed);
      Object.assign(game, fresh);
      game.screen = 'play';
    }
    return;
  }
  if (game.screen === 'campaign') {
    if (input.confirm) {
      const fresh = createGame(game.seed);
      Object.assign(game, fresh);
      game.screen = 'play';
    }
    return;
  }
  stepPlay(game, input, step);
}

function stepPlay(game, input, dt) {
  const { ship, wall, dive, harvest, log, run, sector } = game;

  applyThrust(ship, dt, input.keys);
  steerShip(ship, dt, input.keys);
  updateShipDrift(ship, dt);
  setEngineHum(input.keys.thrust, Math.min(1, shipSpeed(ship) / SHIP.maxSpeed));

  expandSupernovaWall(wall, dt);
  const taken = swallowWorlds(wall, sector.worlds, log);
  if (taken.length > 0) playWorldTaken();

  if (input.scan) {
    const card = scanNearestWorld(harvest, ship, sector.worlds, log);
    if (card) {
      harvest.card = card;
      playScanPing();
    }
  }
  if (harvest.target) harvest.cardOpenSec += dt;

  const done = channelHarvestBeam(harvest, ship, dt, input.keys.harvest, sector.worlds, dive, log, run);
  if (done) playHarvestTone(depthMultiplier(dive));
  if (harvest.target && (harvest.target.state === 'lit' || harvest.target.state === 'taken')) {
    harvest.target = null;
    harvest.card = null;
  }

  if (input.dive && canDive(dive)) {
    if (diveDeeper(dive, ship, wall)) {
      playDiveChord();
      recordDiscovery(log, `DIVE TO ${['RIM', 'DRIFT', 'DEEP', 'CORE'][dive.level]} — WAVE 20s CLOSER`, 'danger');
    }
  }
  if (input.map) game.screen = 'map';
  if (input.pause) game.screen = 'paused';

  // The wall reaches the ship.
  const shipR = shipRadiusFromStar(ship);
  if (wall.radius >= shipR) {
    die(game, `THE WAVE REACHED YOU AT DEPTH ×${depthMultiplier(dive)} — ${Math.max(0, Math.round(GATE_RADIUS - shipR))} PX FROM THE GATE`);
    return;
  }
  // Out of fuel, adrift, nowhere near the gate.
  const gate = gatePosition(game);
  const gateDist = distanceTo(ship, gate.x, gate.y);
  if (ship.fuel <= 0 && gateDist > 200) {
    die(game, `OUT OF FUEL, ADRIFT AT DEPTH ×${depthMultiplier(dive)} — THE GATE WAS ${Math.round(gateDist)} PX AWAY`);
    return;
  }
  // Through the gate: the run is banked.
  if (gateDist < 140) {
    escapeSector(game);
  }
}

// --- Autopilot: the same keys a player would press --------------------------
// Used by the screenshot stager and the Node test harness. It flies, scans,
// harvests, dives and flees through the real step function — never by
// teleporting the ship or setting state behind the rules' back.
export function autopilotInput(game) {
  const { ship, sector, wall, dive } = game;
  const input = {
    keys: { thrust: false, brake: false, left: false, right: false, harvest: false },
    scan: false, dive: false, map: false, pause: false, confirm: false,
  };
  const countdown = waveCountdownFor(wall, shipRadiusFromStar(ship));
  const gate = gatePosition(game);

  // Flee when the wave is close or the tank is nearly dry.
  let targetX = gate.x;
  let targetY = gate.y;
  let fleeing = false;
  if (countdown < 45 || ship.fuel < 25) {
    fleeing = true;
  } else {
    const target = nearestWorldInRange(ship, sector.worlds, 1e9);
    if (target) {
      targetX = target.x;
      targetY = target.y;
    }
  }
  const dist = Math.hypot(targetX - ship.x, targetY - ship.y);
  const want = angleTo(ship, targetX, targetY);
  const diff = angleDifference(ship.angle, want);
  if (diff > 0.12) input.keys.right = true;
  else if (diff < -0.12) input.keys.left = true;
  else input.keys.thrust = true;
  if (dist < 260 && shipSpeed(ship) > 220) input.keys.brake = true;
  if (dist < 60 && !fleeing) input.keys.thrust = false;

  if (!fleeing) {
    const near = nearestWorldInRange(ship, sector.worlds, SCAN_RADIUS);
    if (near && near.state === 'unvisited') input.scan = true;
    const harvestable = nearestWorldInRange(ship, sector.worlds, HARVEST_RADIUS);
    if (harvestable && harvestable.state !== 'lit' && harvestable.state !== 'taken') {
      input.keys.harvest = true;
      input.keys.thrust = false;
      // Brake only until the drift is slow enough to hold the beam.
      if (shipSpeed(ship) > 80) input.keys.brake = true;
    }
    // Dive when the current ring is cleared and a deeper ring still pays.
    if (canDive(dive) && countdown > 150) {
      const ring = ['RIM', 'DRIFT', 'DEEP', 'CORE'][dive.level];
      const ringLeft = sector.worlds.some((w) => w.ring === ring && w.state !== 'lit' && w.state !== 'taken');
      const deeperLeft = sector.worlds.some((w) => ['RIM', 'DRIFT', 'DEEP', 'CORE'].indexOf(w.ring) > dive.level && w.state !== 'lit' && w.state !== 'taken');
      if (!ringLeft && deeperLeft) input.dive = true;
    }
  }
  return input;
}
