// Tuning for LAST CARTOGRAPHER: every number the rules and the HUD agree on.
// The wave clock, the dive cost and the pay formula are the same values the
// HUD prints, so nothing the player reads is a hidden rule.
export const VIEW_W = 1280;
export const VIEW_H = 720;
export const STEP = 1 / 60;

// Ship LC-47 "PETA".
export const SHIP = {
  maxSpeed: 520, // px/s in world space
  thrustAccel: 430, // px/s^2 while W is held
  brakeDecel: 950, // px/s^2 while S is held
  turnRate: 2.7, // rad/s while A/D is held
  driftDrag: 0.12, // gentle bleed so drift stays readable, never sticky
  fuelMax: 100,
  fuelThrustPerSec: 0.55,
  fuelBrakePerSec: 1.0,
  fuelScanCost: 2,
  fuelDivePercent: 12, // % of max per deep jump
};

// The four depth rings around the dying star. Diving inward pays more and
// costs 20 seconds of wave time, every time, with no exceptions.
export const RINGS = [
  { key: 'RIM', label: 'RIM', mult: 1, inner: 4200, outer: 5200, valueMin: 800, valueMax: 2000 },
  { key: 'DRIFT', label: 'DRIFT', mult: 2, inner: 3000, outer: 4200, valueMin: 2500, valueMax: 5000 },
  { key: 'DEEP', label: 'DEEP', mult: 4, inner: 1800, outer: 3000, valueMin: 6000, valueMax: 12000 },
  { key: 'CORE', label: 'CORE', mult: 8, inner: 900, outer: 1800, valueMin: 12000, valueMax: 30000 },
];
export const DIVE_WAVE_COST_SEC = 20; // one deep jump pulls the wave 20 s closer
export const DIVE_MAX_CHARGES = 3; // one charge per world harvested

// Scanner and harvest beam.
export const SCAN_RADIUS = 340;
export const SCAN_OPEN_SEC = 0.8; // card types itself open over this long
export const HARVEST_RADIUS = 300;
export const HARVEST_BASE_SEC = 6; // plus 1 s per 4,000 of world value
export const HARVEST_VALUE_STEP_SEC = 4000;

// The supernova wall: it starts at the star and eats the sector outward.
// Sector 1's wall crosses the RIM in about seven and a half minutes.
export const WALL_START_RADIUS = 420;
export const WALL_SPEED_SECTOR_1 = 10.5; // px/s
export const SECTOR_RADIUS = 5200; // outer edge of the playable sector
export const GATE_RADIUS = 5400; // the escape gate sits just past the edge

// The chase camera: one projection for every world object.
// The projection anchor and the ship's drawn position are DIFFERENT
// points and must never be merged back into one constant: world objects
// converge at the projection anchor (the ship's aim height), while the
// ship sprite is drawn around its own anchor in the bottom band. The
// beam emitter is a part of the ship, deliberately 40 px left of the
// projection anchor.
export const FOV = 500;
export const WORLD_PROJECTION_X = 640;
export const WORLD_PROJECTION_Y = 490;
export const SHIP_DRAW_X = 614;
export const SHIP_DRAW_Y = 622;
export const SHIP_EMITTER_X = 600;
export const SHIP_EMITTER_Y = 490;
export const HORIZON_Y = 168;
export const DEPTH_SQUEEZE = 0.78; // how fast forward distance climbs the screen

// Campaign shape: 47 named worlds across 9 systems.
export const SECTOR_WORLD_COUNTS = [6, 6, 6, 5, 5, 5, 5, 5, 4];
export const TOTAL_WORLDS = 47;
export const TOTAL_DISCOVERIES = 120;

// Screenshots are 1280x720 renders of the real game, never edited.
export const SHOT_W = 1280;
export const SHOT_H = 720;
