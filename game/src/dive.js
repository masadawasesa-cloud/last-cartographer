// MENYELAM: the one gamble. Four depth levels, one multiplier each. Every
// jump pays more and pulls the wave 20 seconds closer — the formula on the
// HUD banner is the whole mechanic, with nothing hidden behind it.
import { RINGS, DIVE_WAVE_COST_SEC, DIVE_MAX_CHARGES, SHIP } from './config.js';
import { pullWaveCloser } from './wave.js';

export function createDive() {
  return { level: 0, charges: 0 };
}

export function depthRing(dive) {
  return RINGS[dive.level];
}

export function depthMultiplier(dive) {
  return RINGS[dive.level].mult;
}

export function depthLabel(dive) {
  return RINGS[dive.level].label;
}

export function canDive(dive) {
  return dive.charges > 0 && dive.level < RINGS.length - 1;
}

// One deep jump: multiplier up, wave 20 s closer, fuel -12%. Returns false
// when the dive drive is empty or the ship is already at CORE.
export function diveDeeper(dive, ship, wall) {
  if (!canDive(dive)) return false;
  dive.charges -= 1;
  dive.level += 1;
  pullWaveCloser(wall);
  ship.fuel = Math.max(0, ship.fuel - (SHIP.fuelMax * SHIP.fuelDivePercent) / 100);
  return true;
}

// Each harvested world charges the drive once, up to three.
export function chargeDiveDrive(dive) {
  dive.charges = Math.min(DIVE_MAX_CHARGES, dive.charges + 1);
}

export function payForDepth(worldValue, dive) {
  return worldValue * depthMultiplier(dive);
}

export function diveCostText() {
  return `1 DEEP JUMP = WAVE ${DIVE_WAVE_COST_SEC}s CLOSER`;
}
