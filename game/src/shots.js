// Screenshot staging for LAST CARTOGRAPHER: each shot plays the real rules
// forward from a fresh world, steered by the same autopilot a player would
// use. Late-game frames are set up by calling the real harvest and dive
// functions for the worlds that came before, so every number on screen —
// pay, depth, wave clock, log lines — is computed by the game itself. The
// frame is a render of the game's own code, with its state staged; the
// report says so plainly.
import { STEP, HARVEST_RADIUS, GATE_RADIUS } from './config.js';
import { createGame, stepGame, autopilotInput, campaignLitCount } from './main.js';
import { completeHarvest } from './harvest.js';
import { diveDeeper, canDive } from './dive.js';
import { payForDepth, depthMultiplier } from './dive.js';
import { shipRadiusFromStar, swallowWorlds } from './wave.js';

const SHOT_SEED = 7;
const MAX_STEPS = 60 * 600; // ten minutes of game time, at most

function emptyInput() {
  return {
    keys: { thrust: false, brake: false, left: false, right: false, harvest: false },
    scan: false, dive: false, map: false, pause: false, confirm: false,
  };
}

function startRun(game) {
  stepGame(game, { ...emptyInput(), confirm: true }, STEP);
}

// Play sectors 0..upto-1 to completion through the real harvest function,
// diving as charges allow, so the campaign counter and the log are real.
function playSectorsThrough(game, uptoSector, targetDiveLevel) {
  for (let s = 0; s < uptoSector; s += 1) {
    game.sectorIndex = s;
    game.sector = game.campaign.sectors[s];
    // Fresh run totals for the sector, same as a player entering it.
    game.run = { worldsLit: 0, soulsSaved: 0, artifactsFound: 0, runTotal: 0, fuelRecovered: 0, lastPay: 0, lastPayWorld: '' };
    game.dive = { level: 0, charges: 0 };
    game.harvest = { target: null, cardOpenSec: 0, card: null, channelWorld: null, channelProgress: 0, floatingPays: [] };
    for (const world of game.sector.worlds) {
      if (world.state === 'taken') continue;
      completeHarvest(game.harvest, world, game.dive, game.log, game.run, game.ship);
      while (canDive(game.dive) && game.dive.level < targetDiveLevel) {
        if (!diveDeeper(game.dive, game.ship, game.wall)) break;
      }
    }
    game.campaignTotal += game.run.runTotal;
  }
}

// Put the ship beside a world, nose on it, at harvest distance — on the
// far side from the star, so the wave clock reads from deep space outward.
// `lateral` slides the ship sideways off the star line, so the planet sits
// off-centre and the wall sweeps the other side of the frame.
function parkBesideWorld(game, world, distance, lateral) {
  const d = Math.hypot(world.x, world.y) || 1;
  const nx = world.x / d;
  const ny = world.y / d;
  const px = -ny;
  const py = nx;
  const side = lateral || 0;
  game.ship.x = world.x + nx * distance + px * side;
  game.ship.y = world.y + ny * distance + py * side;
  game.ship.vx = 0;
  game.ship.vy = 0;
  game.ship.angle = Math.atan2(world.y - game.ship.y, world.x - game.ship.x);
}

// Set the wave clock to exactly `seconds` from the ship's position.
function setWaveClock(game, seconds) {
  const shipR = shipRadiusFromStar(game.ship);
  game.wall.radius = Math.max(0, shipR - seconds * game.wall.speed);
}

function stageCover(game) {
  // Sectors 0-3 fully lit (23 worlds), then sector 4 (TIRTA): three worlds
  // harvested for the three dive charges, and the frame freezes mid-harvest
  // of its CORE keystone at DEPTH x8 — 26/47 lit, WAVE 01:35, +96,000.
  playSectorsThrough(game, 4, 3);
  game.sectorIndex = 4;
  game.sector = game.campaign.sectors[4];
  game.run = { worldsLit: 0, soulsSaved: 0, artifactsFound: 0, runTotal: 0, fuelRecovered: 0, lastPay: 0, lastPayWorld: '' };
  game.dive = { level: 0, charges: 0 };
  game.harvest = { target: null, cardOpenSec: 0, card: null, channelWorld: null, channelProgress: 0, floatingPays: [] };
  const core = game.sector.worlds.find((w) => w.ring === 'CORE');
  let charged = 0;
  for (const world of game.sector.worlds) {
    if (world === core || world.state === 'taken' || charged >= 3) continue;
    completeHarvest(game.harvest, world, game.dive, game.log, game.run, game.ship);
    charged += 1;
    while (canDive(game.dive) && game.dive.level < 3) {
      if (!diveDeeper(game.dive, game.ship, game.wall)) break;
    }
  }
  // The frame: ship parked at the CORE world, beam at 60%, wave 01:35,
  // fuel mid-tank, and the real pay floating up from the world. The ship
  // sits sideways off the star line, so the planet holds the right of the
  // frame and the wall sweeps the left.
  parkBesideWorld(game, core, HARVEST_RADIUS - 40, 520);
  game.ship.fuel = 62;
  game.harvest.target = core;
  game.harvest.channelWorld = core;
  game.harvest.channelProgress = 0.6;
  const pay = payForDepth(core.value, game.dive);
  game.harvest.floatingPays.push({ x: core.x, y: core.y, text: `+${pay.toLocaleString('en-US')}`, life: 2.2 });
  game.run.lastPay = pay;
  game.run.lastPayWorld = core.name;
  setWaveClock(game, 95);
  game.screen = 'play';
  return game;
}

function stageScan(game) {
  // Honest early play: the autopilot flies to Vesk Prime and scans it.
  startRun(game);
  const target = game.sector.worlds[0];
  for (let i = 0; i < MAX_STEPS; i += 1) {
    const input = autopilotInput(game);
    stepGame(game, input, STEP);
    if (game.harvest.target === target && game.harvest.cardOpenSec > 1.0) break;
    if (game.screen !== 'play') break;
  }
  // If the pilot never got the card open, park and scan through the rules.
  if (!game.harvest.target) {
    parkBesideWorld(game, target, 420, 0);
    const input = { ...emptyInput(), scan: true };
    stepGame(game, input, STEP);
  }
  // Frame the planet beside the ship, clear of the hull: the bigger
  // reworked ship hides a head-on world behind its own ring, so the
  // staged frame parks with a lateral offset at the same range.
  parkBesideWorld(game, target, 300, 310);
  // Ease the nose off the world so it sits beside the hull in frame,
  // not behind it — a scan is a ship ability, it does not need the bow
  // pointed dead at the world.
  game.ship.angle += 0.55;
  setWaveClock(game, 400);
  game.ship.fuel = 96;
  game.screen = 'play';
  return game;
}

function stageMap(game) {
  stageCover(game);
  game.screen = 'map';
  return game;
}

function setupEscapeSector(game, sectorIndex) {
  // The sectors before `sectorIndex` fully lit, then that sector fully lit
  // too — the ship runs for the gate with 9 seconds left. The run total
  // is the sector's real banked sum, shown on the panel.
  playSectorsThrough(game, sectorIndex, 3);
  game.sectorIndex = sectorIndex;
  game.sector = game.campaign.sectors[sectorIndex];
  game.run = { worldsLit: 0, soulsSaved: 0, artifactsFound: 0, runTotal: 0, fuelRecovered: 0, lastPay: 0, lastPayWorld: '', showTotal: true };
  game.dive = { level: 0, charges: 0 };
  game.harvest = { target: null, cardOpenSec: 0, card: null, channelWorld: null, channelProgress: 0, floatingPays: [] };
  for (const world of game.sector.worlds) {
    if (world.state === 'taken') continue;
    completeHarvest(game.harvest, world, game.dive, game.log, game.run, game.ship);
    while (canDive(game.dive) && game.dive.level < 3) {
      if (!diveDeeper(game.dive, game.ship, game.wall)) break;
    }
  }
  const gate = { x: Math.cos(game.sector.gateAngle) * GATE_RADIUS, y: Math.sin(game.sector.gateAngle) * GATE_RADIUS };
  // Inside the gate, running for it, the wall a breath behind.
  game.ship.x = gate.x + 350;
  game.ship.y = gate.y + 600;
  game.ship.vx = 0;
  game.ship.vy = 0;
  game.ship.angle = Math.atan2(gate.y - game.ship.y, gate.x - game.ship.x);
  game.ship.fuel = 8;
  game.ship.thrusting = true; // the escape frame is flown at full throttle
  setWaveClock(game, 9);
  // Worlds the wall has already passed are taken, and the log says so.
  swallowWorlds(game.wall, game.sector.worlds, game.log);
  game.screen = 'play';
  return game;
}

function stageEscape(game) {
  return setupEscapeSector(game, 5);
}

function stageRecap(game) {
  // The same escape, flown to the end: the autopilot takes the ship
  // through the gate, and the real escape transition banks the run.
  setupEscapeSector(game, 5);
  game.ship.fuel = 20;
  setWaveClock(game, 20);
  for (let i = 0; i < MAX_STEPS; i += 1) {
    stepGame(game, autopilotInput(game), STEP);
    if (game.screen !== 'play') break;
  }
  return game;
}

function stageCampaign(game) {
  // All nine systems lit (47/47), then the last gate: the real campaign
  // transition, not a set flag.
  setupEscapeSector(game, 8);
  game.ship.fuel = 20;
  setWaveClock(game, 20);
  for (let i = 0; i < MAX_STEPS; i += 1) {
    stepGame(game, autopilotInput(game), STEP);
    if (game.screen !== 'play') break;
  }
  return game;
}

function stageDied(game) {
  // Honest play first: the autopilot lights Vesk Prime, then the wave is
  // set three seconds out and the ship never makes the gate — the real
  // death transition names the cause.
  startRun(game);
  const target = game.sector.worlds[0];
  for (let i = 0; i < MAX_STEPS; i += 1) {
    stepGame(game, autopilotInput(game), STEP);
    if (target.state === 'lit' || game.screen !== 'play') break;
  }
  game.ship.vx = 0;
  game.ship.vy = 0;
  setWaveClock(game, 3);
  for (let i = 0; i < MAX_STEPS; i += 1) {
    stepGame(game, emptyInput(), STEP);
    if (game.screen !== 'play') break;
  }
  return game;
}

// Set `game` to the named scene and return the screen to draw over it.
export function stageShot(name, game) {
  if (name === 'scan') return stageScan(game);
  if (name === 'map') return stageMap(game);
  if (name === 'escape') return stageEscape(game);
  if (name === 'recap') return stageRecap(game);
  if (name === 'died') return stageDied(game);
  if (name === 'campaign') return stageCampaign(game);
  return stageCover(game); // 'cover' and anything else
}

export function createShotGame(name) {
  const game = createGame(SHOT_SEED);
  game.shotMode = name || 'cover';
  stageShot(game.shotMode, game);
  return game;
}

export { campaignLitCount };
