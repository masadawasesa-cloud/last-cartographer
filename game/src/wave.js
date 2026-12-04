// The supernova wall: it expands from the dying star and eats the sector
// outward, permanently. The WAVE clock is the time until it reaches the
// ship's own distance from the star — the same number the HUD prints.
import { WALL_START_RADIUS, DIVE_WAVE_COST_SEC } from './config.js';
import { recordTaken } from './log.js';

export function createWall(wallSpeed) {
  return { radius: WALL_START_RADIUS, speed: wallSpeed };
}

export function expandSupernovaWall(wall, dt) {
  wall.radius += wall.speed * dt;
  return wall.radius;
}

// Seconds until the wall reaches a ship sitting at `shipRadius` from the
// star. Zero or less means the wall is already on top of it.
export function waveCountdownFor(wall, shipRadius) {
  return Math.max(0, (shipRadius - wall.radius) / wall.speed);
}

// A deep jump pulls the wave 20 seconds closer: the wall jumps forward by
// exactly what 20 seconds of expansion would have covered.
export function pullWaveCloser(wall) {
  wall.radius += wall.speed * DIVE_WAVE_COST_SEC;
  return wall.radius;
}

// Worlds the wall has passed are gone for good, and the log says so.
export function swallowWorlds(wall, worlds, log) {
  const taken = [];
  for (const world of worlds) {
    if (world.state !== 'taken' && world.state !== 'lit' && world.radius < wall.radius) {
      world.state = 'taken';
      recordTaken(log, world.name);
      taken.push(world);
    }
  }
  return taken;
}

export function shipRadiusFromStar(ship) {
  return Math.hypot(ship.x, ship.y);
}

export function formatWaveClock(seconds) {
  const total = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
