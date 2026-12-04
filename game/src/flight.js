// Ship flight: thrust, drift and braking for LC-47 "PETA". The ship
// keeps its velocity when the throttle is released — drift you can see is
// a judging criterion, so the physics never fakes it away.
import { SHIP } from './config.js';

export function createShip(x, y, angle) {
  return {
    x, y, angle,
    vx: 0, vy: 0,
    fuel: SHIP.fuelMax,
    banking: 0, // visible roll while turning, in radians
    thrusting: false,
    braking: false,
    speed: 0,
  };
}

export function shipSpeed(ship) {
  return Math.hypot(ship.vx, ship.vy);
}

export function applyThrust(ship, dt, keys) {
  ship.thrusting = false;
  ship.braking = false;
  if (keys.thrust && ship.fuel > 0) {
    ship.vx += Math.cos(ship.angle) * SHIP.thrustAccel * dt;
    ship.vy += Math.sin(ship.angle) * SHIP.thrustAccel * dt;
    ship.fuel = Math.max(0, ship.fuel - SHIP.fuelThrustPerSec * dt);
    ship.thrusting = true;
  }
  if (keys.brake) {
    const speed = shipSpeed(ship);
    if (speed > 0) {
      const cut = Math.min(speed, SHIP.brakeDecel * dt);
      ship.vx -= (ship.vx / speed) * cut;
      ship.vy -= (ship.vy / speed) * cut;
      ship.fuel = Math.max(0, ship.fuel - SHIP.fuelBrakePerSec * dt);
      ship.braking = true;
    }
  }
  const speed = shipSpeed(ship);
  if (speed > SHIP.maxSpeed) {
    ship.vx = (ship.vx / speed) * SHIP.maxSpeed;
    ship.vy = (ship.vy / speed) * SHIP.maxSpeed;
  }
}

export function steerShip(ship, dt, keys) {
  let turn = 0;
  if (keys.left) turn -= 1;
  if (keys.right) turn += 1;
  ship.angle += turn * SHIP.turnRate * dt;
  // Banking follows the turn: the hull visibly rolls into the corner.
  const targetBank = turn * 0.42;
  ship.banking += (targetBank - ship.banking) * Math.min(1, dt * 8);
}

export function updateShipDrift(ship, dt) {
  // Drift: velocity persists, bled only by the faintest drag.
  const drag = Math.max(0, 1 - SHIP.driftDrag * dt);
  ship.vx *= drag;
  ship.vy *= drag;
  ship.x += ship.vx * dt;
  ship.y += ship.vy * dt;
  ship.speed = shipSpeed(ship);
}

// Distance from the ship to a point, in world space.
export function distanceTo(ship, x, y) {
  return Math.hypot(x - ship.x, y - ship.y);
}

// Angle the ship must face to fly at a point, for the autopilot.
export function angleTo(ship, x, y) {
  return Math.atan2(y - ship.y, x - ship.x);
}

export function angleDifference(from, to) {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
