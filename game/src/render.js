// Rendering for LAST CARTOGRAPHER: one chase-camera projection for every
// world object, planets pre-painted to sprites, the supernova wall as a
// burning band, and the ship drawn big in the foreground. Far things are
// small and dim, near things are big and detailed — one rule, no exceptions.
//
// Visual rework (round 2): the ship is a panelled ark seen from behind —
// engine bells, solar wings, a glowing archive ring — never a saucer. The
// planets are painted per world from their own seed: layered surfaces,
// a true terminator, night-side city lights, an atmosphere rim. The sky
// is a cylindrical nebula panorama that turns with the ship, warmed from
// the star's side. The wall is layered flame, smoke and embers.
import { VIEW_W, VIEW_H, FOV, WORLD_PROJECTION_X, WORLD_PROJECTION_Y, SHIP_DRAW_X, SHIP_DRAW_Y, SHIP_EMITTER_X, SHIP_EMITTER_Y, DEPTH_SQUEEZE, GATE_RADIUS, SCAN_RADIUS } from './config.js';
import { mulberry32, makeValueNoise, range, hashString } from './random.js';
import { WORLD_TYPES } from './worlds.js';
import { nearestWorldInRange } from './harvest.js';

// The system star's hue, defined once. The nebula's star-glow
// gradient and every planet's atmosphere rim are built from these
// values — there is one star, and this is its colour family.
const STAR_CORE = [255, 116, 44];
const STAR_MID = [214, 64, 26];
const STAR_RIM = [255, 140, 70];

// Visual radius of a world in world units, by ring: the deeper the ring,
// the bigger the planet looms when the ship closes in.
// Visual radius by world TYPE (render only): the ring a world sits in
// is its orbital position, not its size. Scan and harvest ranges are
// separate centre-to-centre gameplay numbers and do not read this.
export const PLANET_RADIUS = { ocean: 360, garden: 350, archive: 480, ember: 330, tomb: 310, forge: 350 };

// The harvest effect's OWN radius table, keyed by orbit ring. These
// are the post-Prompt-4 values (RIM 240, DRIFT 300, DEEP 380, CORE
// 480) and they did not change when the planet discs moved to
// per-type radii in Prompt 5 — Denny's ruling: the planet stage
// changes the discs, never the beam/progress geometry. (A shared
// table silently broke the beam once: the type-keyed lookup of a
// ring name is undefined, and NaN geometry draws nothing.)
export const EFFECT_RADIUS = { RIM: 240, DRIFT: 300, DEEP: 380, CORE: 480 };

// --- Chase projection -------------------------------------------------

// Project a world point into screen space from behind the ship. Forward
// distance shrinks the scale; lateral distance slides across the screen.
// The anchor is the WORLD PROJECTION point (the ship's aim height), not
// the ship sprite's draw position — the two are separate constants.
export function projectToScreen(ship, x, y) {
  const dx = x - ship.x;
  const dy = y - ship.y;
  const fx = Math.cos(ship.angle);
  const fy = Math.sin(ship.angle);
  const forward = dx * fx + dy * fy;
  const lateral = -dx * fy + dy * fx;
  const scale = FOV / (FOV + forward);
  return {
    x: WORLD_PROJECTION_X + lateral * scale,
    y: WORLD_PROJECTION_Y - forward * scale * DEPTH_SQUEEZE,
    scale,
    forward,
    visible: forward > -80 && forward < 3400,
  };
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function angleDiff(from, to) {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// The active target: the world the beam is working on, else the world the
// scan card is open on, else the nearest world still unclaimed. The HUD
// prints its name and this same Euclidean distance — the number that
// drives the projection, never a display-only figure.
export function pickTargetWorld(game) {
  const { ship, sector, harvest } = game;
  if (harvest.channelWorld) return harvest.channelWorld;
  if (harvest.target) return harvest.target;
  return nearestWorldInRange(ship, sector.worlds, 1e9);
}

// --- Nebula: three layers, one sky --------------------------------------
// FAR: broad, soft clouds on a wide cylinder — it turns slowest.
// MID: filament structures, the sky's character — it turns faster.
// NEAR: sparse, soft wisps in projected space — they sweep fastest.
// Each sector paints its own far/mid panoramas from a stable seed
// (sector index + star name), so the same sector always shows the
// same sky and no two sectors share a pattern. Painted layers are
// cached (at most three sectors). The warm wash still gathers on the
// star's side — the nebula is the compass — and no layer ever carries
// a signal colour or a marker-like shape.

const PANO_W = 1600;
const PANO_H = 450;

export function nebulaLayerScroll(layer, ship) {
  // The cylinder offset of a panorama layer. The factors ARE the
  // parallax: far turns and drifts least, mid more.
  const f = layer === 'far' ? { turn: 0.45, pos: 0.006 } : { turn: 0.75, pos: 0.02 };
  const raw = (ship.angle / (Math.PI * 2)) * PANO_W * f.turn + ship.x * f.pos + ship.y * f.pos * 0.4;
  return ((raw % PANO_W) + PANO_W) % PANO_W;
}

function wrapFbmFactory(fbm) {
  return (uu, vv, oct, period, t) => {
    const a = fbm(uu, vv, oct);
    const b = fbm(uu - period, vv, oct);
    return a + (b - a) * t;
  };
}

function paintFarPanorama(seed) {
  const c = document.createElement('canvas');
  c.width = PANO_W;
  c.height = PANO_H;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(PANO_W, PANO_H);
  const wrapA = wrapFbmFactory(makeValueNoise(seed % 100000));
  const wrapB = wrapFbmFactory(makeValueNoise((seed >>> 3) % 100000 + 7));
  const wrapC = wrapFbmFactory(makeValueNoise((seed >>> 5) % 100000 + 13));
  for (let y = 0; y < PANO_H; y += 1) {
    const v = y / PANO_H;
    for (let x = 0; x < PANO_W; x += 1) {
      const t = x / PANO_W;
      const u = t * 14;
      const n1 = wrapA(u, v * 5.5, 4, 14, t);
      const n2 = wrapB(u * 2.7 + 31, v * 11 + 7, 3, 37.8, t);
      const warp = wrapC(u * 0.8 + 90, v * 1.7 + 3, 2, 11.2, t);
      // Softer than the old single panorama: this is the far layer,
      // broad and quiet, so mid filaments and planets sit on top.
      const cloud = clamp01((n1 - 0.36) * 1.6 + (warp - 0.5) * 0.3);
      const wisp = clamp01((n2 - 0.58) * 2.2);
      const i = (y * PANO_W + x) * 4;
      let rr = 6 + cloud * 26 + wisp * 44;
      let gg = 7 + cloud * 17 + wisp * 20;
      let bb = 19 + cloud * 62 + wisp * 62;
      const violet = clamp01((n1 - 0.54) * 1.9);
      rr += violet * 32;
      bb += violet * 22;
      img.data[i] = Math.min(255, rr);
      img.data[i + 1] = Math.min(255, gg);
      img.data[i + 2] = Math.min(255, bb);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function paintMidPanorama(seed) {
  const c = document.createElement('canvas');
  c.width = PANO_W;
  c.height = PANO_H;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(PANO_W, PANO_H);
  const wrapR = wrapFbmFactory(makeValueNoise((seed >>> 4) % 100000 + 29));
  const wrapH = wrapFbmFactory(makeValueNoise((seed >>> 6) % 100000 + 41));
  for (let y = 0; y < PANO_H; y += 1) {
    const v = y / PANO_H;
    const bandFade = Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, (v - 0.04) / 0.92))), 0.7);
    for (let x = 0; x < PANO_W; x += 1) {
      const t = x / PANO_W;
      const u = t * 16;
      const n = wrapR(u, v * 6.5 + 3, 3, 16, t);
      const ridge = 1 - Math.abs(2 * n - 1);
      const fil = clamp01((ridge - 0.87) * 7) * bandFade;
      if (fil <= 0.01) continue;
      const hueMix = wrapH(u * 0.7 + 55, v * 2 + 9, 2, 11.2, t);
      const i = (y * PANO_W + x) * 4;
      // Indigo filaments shading toward magenta; never a signal hue.
      // Kept thin and faint: structure over the far layer, never a
      // second sky that fills the frame.
      img.data[i] = 74 + hueMix * 88;
      img.data[i + 1] = 62 + hueMix * 30;
      img.data[i + 2] = 148 - hueMix * 18;
      img.data[i + 3] = Math.min(120, fil * 130);
    }
  }
  ctx.putImageData(img, 0, 0);
  // A few soft knots where filaments gather.
  const rng = mulberry32(seed ^ 0x9e37);
  for (let k = 0; k < 14; k += 1) {
    const kx = rng() * PANO_W;
    const ky = PANO_H * (0.25 + rng() * 0.5);
    const kr = 30 + rng() * 80;
    const grad = ctx.createRadialGradient(kx, ky, 0, kx, ky, kr);
    grad.addColorStop(0, 'rgba(168,150,255,0.13)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(kx - kr, ky - kr, kr * 2, kr * 2);
  }
  return c;
}

const nebulaCache = new Map();

function sectorNebula(game) {
  const key = `${game.sectorIndex ?? 0}|${game.sector.star}`;
  let entry = nebulaCache.get(key);
  if (!entry) {
    const seed = hashString(`neb|${key}`);
    entry = { far: paintFarPanorama(seed), mid: paintMidPanorama(seed ^ 0x51ab) };
    nebulaCache.set(key, entry);
    if (nebulaCache.size > 3) nebulaCache.delete(nebulaCache.keys().next().value);
  }
  return entry;
}

function drawPanoLayer(ctx, canvas, off, yOff) {
  ctx.drawImage(canvas, off, 0, PANO_W - off, PANO_H, 0, yOff, PANO_W - off, VIEW_H + 100);
  if (off > 0) {
    ctx.drawImage(canvas, 0, 0, off, PANO_H, PANO_W - off, yOff, off, VIEW_H + 100);
  }
}

// Near wisps: soft, elongated dust shapes in projected space. They
// are the closest layer, so they sweep fastest as the ship moves —
// pure depth cueing, far too faint and soft to read as objects.
const wispSprites = [];
{
  for (let v = 0; v < 3; v += 1) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const wctx = c.getContext('2d');
    const rng = mulberry32(6000 + v * 77);
    for (let k = 0; k < 7; k += 1) {
      const gx = 40 + rng() * 176;
      const gy = 34 + rng() * 60;
      const gr = 26 + rng() * 52;
      const grad = wctx.createRadialGradient(gx, gy, 0, gx, gy, gr);
      grad.addColorStop(0, v === 1 ? 'rgba(150,138,180,0.16)' : 'rgba(126,120,168,0.15)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      wctx.fillStyle = grad;
      wctx.fillRect(gx - gr, gy - gr, gr * 2, gr * 2);
    }
    wispSprites.push(c);
  }
}

const wisps = [];
{
  const rng = mulberry32(8181);
  for (let i = 0; i < 24; i += 1) {
    wisps.push({
      x: range(rng, -1600, 1600), y: range(rng, -1600, 1600),
      s: range(rng, 150, 380), sprite: i % 3, alpha: range(rng, 0.35, 0.8),
      rot: rng() * Math.PI,
    });
  }
}

function drawNearWisps(ctx, ship) {
  for (const w of wisps) {
    if (w.x - ship.x > 1600) w.x -= 3200;
    if (w.x - ship.x < -1600) w.x += 3200;
    if (w.y - ship.y > 1600) w.y -= 3200;
    if (w.y - ship.y < -1600) w.y += 3200;
    const p = projectToScreen(ship, w.x, w.y);
    if (!p.visible) continue;
    const size = w.s * p.scale;
    if (size < 30 || size > 900) continue;
    ctx.save();
    ctx.globalAlpha = w.alpha * 0.16 * clamp01(p.scale * 1.6);
    ctx.translate(p.x, p.y);
    ctx.rotate(w.rot);
    ctx.drawImage(wispSprites[w.sprite], -size, -size / 2, size * 2, size);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

function drawNebula(ctx, game) {
  const { ship, dive, wall } = game;
  const layers = sectorNebula(game);
  const yOff = -50 + Math.min(30, Math.hypot(ship.x, ship.y) * 0.004);
  drawPanoLayer(ctx, layers.far, nebulaLayerScroll('far', ship), yOff);
  drawPanoLayer(ctx, layers.mid, nebulaLayerScroll('mid', ship), yOff);
  drawNearWisps(ctx, ship);
  // Dark space held around the active target: a soft local dim over
  // the sky layers only (worlds, the star, and the wall are drawn
  // after this and are untouched), so filaments never compete with
  // the planet the player is working on.
  const tgt = pickTargetWorld(game);
  if (tgt) {
    const tp = projectToScreen(ship, tgt.x, tgt.y);
    if (tp.visible) {
      const tr = PLANET_RADIUS[tgt.type] * tp.scale * 1.7 + 70;
      const dg = ctx.createRadialGradient(tp.x, tp.y, tr * 0.3, tp.x, tp.y, tr);
      dg.addColorStop(0, 'rgba(3,4,10,0.45)');
      dg.addColorStop(1, 'rgba(3,4,10,0)');
      ctx.fillStyle = dg;
      ctx.fillRect(tp.x - tr, tp.y - tr, tr * 2, tr * 2);
    }
  }
  // Warm wash from the star's side: stronger when the ship faces the
  // star, dives deeper, or the wall closes in.
  const starDir = Math.atan2(-ship.y, -ship.x);
  const facing = clamp01((Math.cos(angleDiff(ship.angle, starDir)) + 0.4) / 1.4);
  const shipR = Math.hypot(ship.x, ship.y);
  const countdown = Math.max(0, (shipR - wall.radius) / wall.speed);
  const heat = clamp01(0.22 + dive.level * 0.16 + facing * 0.3 + (countdown < 120 ? (120 - countdown) / 300 : 0));
  const sp = projectToScreen(ship, 0, 0);
  const gx = Math.max(-260, Math.min(VIEW_W + 260, sp.x));
  const gy = Math.max(-200, Math.min(VIEW_H + 200, sp.y));
  const grad = ctx.createRadialGradient(gx, gy, 60, gx, gy, 880);
  grad.addColorStop(0, `rgba(${STAR_CORE[0]},${STAR_CORE[1]},${STAR_CORE[2]},${0.34 * heat})`);
  grad.addColorStop(0.55, `rgba(${STAR_MID[0]},${STAR_MID[1]},${STAR_MID[2]},${0.16 * heat})`);
  grad.addColorStop(1, 'rgba(120,20,10,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
}

const STAR_LAYERS = [
  { count: 110, par: 0.12, size: 1, bright: 0.55 },
  { count: 70, par: 0.3, size: 1.6, bright: 0.8 },
  { count: 26, par: 0.55, size: 2.4, bright: 1.0 },
];
const starFields = STAR_LAYERS.map((layer, li) => {
  const rng = mulberry32(9000 + li * 131);
  const stars = [];
  for (let i = 0; i < layer.count; i += 1) {
    stars.push({ x: rng() * 2400, y: rng() * 1600, phase: rng() * Math.PI * 2, cross: rng() < 0.14 });
  }
  return { layer, stars };
});

function drawStarfield(ctx, ship, timeSec) {
  const rot = Math.PI / 2 - ship.angle;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  for (const field of starFields) {
    const { layer, stars } = field;
    for (const star of stars) {
      let lx = star.x - ship.x * layer.par;
      let ly = star.y - ship.y * layer.par;
      lx = ((lx % 2400) + 2400) % 2400 - 1200;
      ly = ((ly % 1600) + 1600) % 1600 - 800;
      const rx = lx * cos - ly * sin;
      const ry = lx * sin + ly * cos;
      const sx = VIEW_W / 2 + rx;
      const sy = VIEW_H / 2 + ry * 0.8;
      if (sx < -10 || sx > VIEW_W + 10 || sy < -10 || sy > VIEW_H + 10) continue;
      const tw = 0.65 + 0.35 * Math.sin(timeSec * 1.7 + star.phase);
      const a = layer.bright * tw;
      ctx.globalAlpha = a;
      ctx.fillStyle = '#dfe9ff';
      ctx.fillRect(sx, sy, layer.size, layer.size);
      if (star.cross) {
        ctx.globalAlpha = a * 0.8;
        ctx.fillRect(sx - 4, sy - 0.5, 8, 1);
        ctx.fillRect(sx - 0.5, sy - 4, 1, 8);
      }
    }
  }
  ctx.globalAlpha = 1;
}

// --- Debris ---------------------------------------------------------------
// Three classes in loose clusters: fine dust, irregular rocks, and a
// few large wreck fragments. Each item's silhouette is painted ONCE
// to its own small canvas — a jagged polygon with a lit face and a
// dark face, wrecks with one long straight hull edge and panel seams.
// No lights, no markers, no signal colours: debris is a speed and
// depth witness only, and it never interacts with anything. Around
// the active target and the harvest beam it thins out or steps aside
// entirely, so it can never cover the planet, the beam, or a label.

function paintDebrisSprite(item) {
  const pad = 4;
  const size = Math.ceil(item.r * 2) + pad * 2;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const rng = mulberry32(item.seed);
  const cx = size / 2;
  const cy = size / 2;
  const pts = [];
  const n = item.cls === 'wreck' ? 7 : 8;
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * Math.PI * 2;
    const rr = item.r * (0.62 + rng() * 0.5);
    pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.82]);
  }
  if (item.cls === 'wreck') {
    // One long straight edge, like a sheared hull plate.
    pts[0] = [cx - item.r * 0.95, cy - item.r * 0.3];
    pts[1] = [cx + item.r * 0.95, cy - item.r * 0.42];
  }
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
  };
  path();
  ctx.fillStyle = `rgb(${Math.round(52 * item.tone + 26)},${Math.round(44 * item.tone + 20)},${Math.round(38 * item.tone + 16)})`;
  ctx.fill();
  // The lit face: a lighter wedge toward the sprite's upper-left,
  // clipped to the silhouette. Rotation carries it around, so the
  // light seems to slide across the tumbling fragment.
  ctx.save();
  path();
  ctx.clip();
  const grad = ctx.createLinearGradient(cx - item.r, cy - item.r, cx + item.r * 0.4, cy + item.r * 0.6);
  grad.addColorStop(0, `rgba(204,186,158,${0.66 * item.tone + 0.24})`);
  grad.addColorStop(0.55, 'rgba(120,104,84,0.12)');
  grad.addColorStop(1, 'rgba(0,0,0,0.28)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  if (item.cls === 'wreck') {
    ctx.strokeStyle = 'rgba(10,8,6,0.5)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 3; i += 1) {
      const yy = cy - item.r * 0.4 + i * item.r * 0.38;
      ctx.beginPath();
      ctx.moveTo(cx - item.r * 0.8, yy);
      ctx.lineTo(cx + item.r * 0.8, yy + item.r * 0.1);
      ctx.stroke();
    }
  }
  ctx.restore();
  return c;
}

function paintDustSprite(item) {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 8;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(8, 4, 0, 8, 4, 7);
  grad.addColorStop(0, `rgba(168,158,140,${0.5 * item.tone + 0.2})`);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 16, 8);
  return c;
}

const debris = [];
{
  const rng = mulberry32(4242);
  const clusters = [];
  for (let i = 0; i < 5; i += 1) clusters.push({ x: range(rng, -2300, 2300), y: range(rng, -2300, 2300) });
  const addItems = (count, cls, rMin, rMax, spread) => {
    for (let i = 0; i < count; i += 1) {
      const cl = clusters[Math.floor(rng() * clusters.length)];
      const item = {
        cls,
        x: cl.x + (rng() + rng() - 1) * spread,
        y: cl.y + (rng() + rng() - 1) * spread,
        r: range(rng, rMin, rMax),
        rot: rng() * Math.PI * 2,
        spin: range(rng, -0.35, 0.35) * (cls === 'wreck' ? 0.4 : 1),
        tone: range(rng, 0.3, 0.75),
        seed: 1000 + debris.length * 131,
        sprite: null,
      };
      item.sprite = cls === 'dust' ? paintDustSprite(item) : paintDebrisSprite(item);
      debris.push(item);
    }
  };
  addItems(44, 'dust', 1, 2.2, 900);
  addItems(20, 'rock', 3.5, 9.5, 620);
  addItems(8, 'wreck', 11, 19, 520);
  // A near subset on a tighter wrap cell, so some dust and rocks are
  // usually in the ship's near field — the speed witness a player
  // actually sees at the frame's edges.
  const nearClusters = [{ x: 0, y: 0 }];
  for (let i = 0; i < 13; i += 1) {
    const cl = nearClusters[0];
    const cls = i < 8 ? 'dust' : i < 11 ? 'rock' : 'wreck';
    const item = {
      cls,
      x: cl.x + (rng() + rng() - 1) * 950,
      y: cl.y + (rng() + rng() - 1) * 950,
      r: cls === 'dust' ? range(rng, 1, 2.2) : cls === 'rock' ? range(rng, 6, 13) : range(rng, 12, 18),
      rot: rng() * Math.PI * 2,
      spin: range(rng, -0.35, 0.35) * (cls === 'wreck' ? 0.4 : 1),
      tone: range(rng, 0.35, 0.8),
      seed: 5000 + i * 131,
      sprite: null,
      wrap: 950,
    };
    item.sprite = cls === 'dust' ? paintDustSprite(item) : paintDebrisSprite(item);
    debris.push(item);
  }
}

// Read-only view of the debris field's current screen positions —
// used by the staging pages to pick a real moment (and by tests).
// Apply only the debris wrap shifts for a ship position, without
// drawing — lets staging/tools evaluate the field cheaply.
export function settleDebris(ship) {
  for (const rock of debris) {
    const wrap = rock.wrap || 2600;
    for (let k = 0; k < 4; k += 1) {
      if (rock.x - ship.x > wrap) rock.x -= wrap * 2;
      else if (rock.x - ship.x < -wrap) rock.x += wrap * 2;
      else break;
    }
    for (let k = 0; k < 4; k += 1) {
      if (rock.y - ship.y > wrap) rock.y -= wrap * 2;
      else if (rock.y - ship.y < -wrap) rock.y += wrap * 2;
      else break;
    }
  }
}

export function debrisScreenDump(ship) {
  const out = [];
  for (const rock of debris) {
    const p = projectToScreen(ship, rock.x, rock.y);
    if (!p.visible) continue;
    out.push({ cls: rock.cls, x: p.x, y: p.y, r: Math.max(0.7, rock.r * p.scale) });
  }
  return out;
}

function drawDebris(ctx, ship, dt, game) {
  // Protection zone: the active target's disc, and the harvest beam
  // segment while a channel runs. Debris yields to both.
  let shield = null;
  let beam = null;
  if (game) {
    const t = pickTargetWorld(game);
    if (t) {
      const tp = projectToScreen(ship, t.x, t.y);
      if (tp.visible) shield = { x: tp.x, y: tp.y, r: PLANET_RADIUS[t.type] * tp.scale * 1.12 };
    }
    const cw = game.harvest.channelWorld;
    if (cw) {
      const cp = projectToScreen(ship, cw.x, cw.y);
      if (cp.visible) {
        const pr = EFFECT_RADIUS[cw.ring] * cp.scale;
        const blend = Math.min(1, Math.max(0, (cp.forward - 300) / 150));
        beam = {
          x1: 0, y1: 0,
          x2: cp.x + (-0.35 + (-0.42 + 0.35) * blend) * pr,
          y2: cp.y + (0.18 + (0.55 - 0.18) * blend) * pr,
        };
        const e = shipEmitterScreen(ship, game.harvest, 0);
        beam.x1 = e.x; beam.y1 = e.y;
      }
    }
  }
  const segDist = (px, py, b) => {
    const vx = b.x2 - b.x1;
    const vy = b.y2 - b.y1;
    const L2 = vx * vx + vy * vy || 1;
    const tt = Math.max(0, Math.min(1, ((px - b.x1) * vx + (py - b.y1) * vy) / L2));
    return Math.hypot(px - (b.x1 + vx * tt), py - (b.y1 + vy * tt));
  };
  for (const rock of debris) {
    const wrap = rock.wrap || 2600;
    if (rock.x - ship.x > wrap) rock.x -= wrap * 2;
    if (rock.x - ship.x < -wrap) rock.x += wrap * 2;
    if (rock.y - ship.y > wrap) rock.y -= wrap * 2;
    if (rock.y - ship.y < -wrap) rock.y += wrap * 2;
    rock.rot += rock.spin * dt;
    const p = projectToScreen(ship, rock.x, rock.y);
    if (!p.visible) continue;
    let alpha = (rock.cls === 'dust' ? 0.3 : 0.5) + 0.45 * p.scale;
    if (shield && Math.hypot(p.x - shield.x, p.y - shield.y) < shield.r + rock.r * p.scale) {
      if (rock.cls !== 'dust') continue;
      alpha *= 0.25;
    }
    if (beam && segDist(p.x, p.y, beam) < 16 + rock.r * p.scale) {
      if (rock.cls !== 'dust') continue;
      alpha *= 0.3;
    }
    const r = Math.max(0.7, rock.r * p.scale);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(rock.rot);
    ctx.globalAlpha = Math.min(0.85, alpha);
    ctx.drawImage(rock.sprite, -r - 4 * p.scale, -r - 4 * p.scale, (r + 4 * p.scale) * 2, (r + 4 * p.scale) * 2);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

// --- Planets: pre-painted sprites -----------------------------------------
// Every world's face is painted ONCE, from its own seed, and cached: the
// pattern a player sees far away is the same pattern that fills the frame
// up close. Surfaces are layered fields — continents, detail, cloud —
// lit from the system star: the light direction is the world's own
// direction toward the sector origin, so each world's terminator falls
// on its star side, and the cached face never depends on the camera.

const planetSprites = new Map();
const SPRITE = 512;

// Deterministic sparkle hash for night-side city lights.
function sparkle(x, y, seed) {
  let h = (x * 374761393 + y * 668265263 + seed * 974634211) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function mix3(a, b, c, t) {
  // Three-stop ramp: a -> b over the first half, b -> c over the second.
  if (t < 0.5) {
    const u = t * 2;
    return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
  }
  const u = t * 2 - 1;
  return [b[0] + (c[0] - b[0]) * u, b[1] + (c[1] - b[1]) * u, b[2] + (c[2] - b[2]) * u];
}

const SURFACES = {
  ocean: {
    deep: [10, 42, 92], mid: [22, 96, 168], shallow: [64, 178, 196],
    landLow: [52, 128, 92], landHigh: [196, 178, 118], cloud: true, lights: true,
  },
  garden: {
    // Far-sprite cue (Denny's polish): a clearly darker sea and a
    // saturated green canopy, so a garden world reads green-on-dark
    // at thumbnail size where ocean reads bright cyan with pale,
    // sandy land. Palette only — seeds and shapes unchanged.
    deep: [6, 28, 58], mid: [10, 56, 88], shallow: [30, 96, 120],
    landLow: [34, 132, 44], landHigh: [168, 204, 96], cloud: true, lights: true,
  },
  archive: {
    deep: [118, 82, 34], mid: [186, 146, 76], shallow: [242, 216, 152],
    landLow: [140, 100, 44], landHigh: [246, 222, 150], cloud: false, lights: false,
  },
  ember: {
    deep: [12, 8, 9], mid: [40, 26, 22], shallow: [84, 50, 32],
    landLow: [70, 34, 20], landHigh: [128, 66, 34], cloud: false, lights: false,
  },
  tomb: {
    deep: [52, 54, 60], mid: [104, 106, 114], shallow: [152, 154, 162],
    landLow: [88, 90, 98], landHigh: [178, 180, 188], cloud: false, lights: false,
  },
  forge: {
    deep: [20, 10, 12], mid: [66, 26, 24], shallow: [110, 48, 34],
    landLow: [84, 36, 28], landHigh: [150, 74, 44], cloud: false, lights: false,
  },
};

function landmarkAnchors(world) {
  const seed = hashString(`${world.name}|${world.id}|${world.type}|anchors`);
  const rng = mulberry32(seed);
  return {
    vault: { x: (rng() - 0.5) * 0.4, y: (rng() - 0.5) * 0.26 },
    monument: { x: (rng() - 0.5) * 0.46, y: (rng() - 0.5) * 0.32 },
    forge: { x: (rng() - 0.5) * 0.36, y: (rng() - 0.5) * 0.26 },
    vents: [
      { x: (rng() - 0.5) * 0.9, y: (rng() - 0.5) * 0.9 },
      { x: (rng() - 0.5) * 0.9, y: (rng() - 0.5) * 0.9 },
      { x: (rng() - 0.5) * 0.9, y: (rng() - 0.5) * 0.9 },
    ],
  };
}

function paintPlanetSprite(world) {
  const type = WORLD_TYPES[world.type];
  const surf = SURFACES[world.type];
  const size = type.silhouette === 'ringed' ? 832 : SPRITE;
  const cx = size / 2;
  const cy = size / 2;
  // The disc radius is ALWAYS 240 sprite px, whatever the canvas:
  // ringed worlds get a wider canvas so the rings (to 1.66 disc
  // radii) are real geometry instead of strokes clipped at the edge.
  const R = 240;
  const seed = hashString(`${world.name}|${world.id}|${world.type}`);
  const rng = mulberry32(seed);
  const fbmLand = makeValueNoise(seed % 100000);
  const fbmDetail = makeValueNoise((seed >>> 3) % 100000 + 7);
  const fbmCloud = makeValueNoise((seed >>> 5) % 100000 + 13);
  const o1 = rng() * 40;
  const o2 = rng() * 40;
  const o3 = rng() * 40;
  // Star light for THIS world: unit vector from the world toward the
  // star at the sector origin, in world (map-frame) coordinates, plus
  // a toward-viewer component so the day side reads as a sphere.
  const wl = Math.hypot(world.x, world.y) || 1;
  const LX = -world.x / wl;
  const LY = -world.y / wl;
  const anchors = landmarkAnchors(world);

  const main = document.createElement('canvas');
  main.width = size;
  main.height = size;
  const ctx = main.getContext('2d');

  // Ring, back half: drawn first, the disc covers its middle. The ring
  // is many fine striations, like the reference — not three thick hoops.
  const ringed = type.silhouette === 'ringed';
  const ringBands = [];
  if (ringed) {
    for (let k = 0; k < 16; k += 1) {
      const rr = 1.3 + k * 0.032 + rng() * 0.012;
      ringBands.push({
        r: rr,
        w: 1.5 + rng() * 3.4,
        a: 0.16 + rng() * 0.5,
        tone: rng(),
      });
    }
    ringBands.push({ r: 1.47, w: 5, a: 0.6, tone: 0.8 });
    ringBands.push({ r: 1.66, w: 3.4, a: 0.5, tone: 0.4 });
  }
  const strokeRing = (c2) => {
    for (const band of ringBands) {
      const warm = band.tone > 0.6;
      c2.strokeStyle = warm
        ? `rgba(238,200,116,${band.a})`
        : `rgba(168,128,62,${band.a})`;
      c2.lineWidth = band.w;
      c2.beginPath();
      c2.ellipse(0, 0, R * band.r, R * band.r * 0.3, 0, 0, Math.PI * 2);
      c2.stroke();
    }
  };
  if (ringed) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.42);
    strokeRing(ctx);
    ctx.restore();
  }

  // The surface: one pass, every pixel from the world's own fields.
  const img = ctx.createImageData(size, size);
  const L = [LX, LY, 0.62];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (x - cx) / R;
      const dy = (y - cy) / R;
      const d2 = dx * dx + dy * dy;
      if (d2 > 1) continue;
      const nz = Math.sqrt(1 - d2);
      const diff = Math.max(0, dx * L[0] + dy * L[1] + nz * L[2]);
      // Living worlds get the reference's hard terminator — a nearly
      // black night side — the dead ones keep a softer falloff.
      const light = (world.type === 'ocean' || world.type === 'garden')
        ? 0.03 + Math.pow(diff, 1.3) * 1.14
        : 0.06 + Math.pow(diff, 0.9) * 1.02;
      const i = (y * size + x) * 4;
      const landScale = world.type === 'garden' ? 1.85 : 2.3;
      const cont = fbmLand(dx * landScale + o1, dy * landScale + o2, 3);
      const det = fbmDetail(dx * 6.5 + o3, dy * 6.5, 2);
      let col;
      if (world.type === 'ember') {
        // Two ridged fields crossed make a branching crack NETWORK, not
        // blobs: orange-red in the thin cracks, yellow-white where the
        // network crests widest. Lava emits its own light, so the glow
        // is added after the sun shading, not multiplied by it.
        const ridge1 = 1 - Math.abs(2 * fbmLand(dx * 3.1 + o1, dy * 3.1 + o2, 3) - 1);
        const ridge2 = 1 - Math.abs(2 * fbmDetail(dx * 6.3 + o3, dy * 6.3, 2) - 1);
        const net = Math.max(ridge1, ridge2 * 0.92);
        // Hotspots are uneven: a slow heat field decides which parts
        // of the crack network actually glow, and how hard.
        const hot = world.type === 'ember'
          ? 0.35 + fbmCloud(dx * 1.7 + o2, dy * 1.7, 2) * 1.05
          : 1;
        const crack = Math.pow(clamp01((net - 0.85) / 0.15), 1.5) * hot;
        const core = Math.pow(clamp01((net - 0.94) / 0.06), 2);
        col = mix3(surf.deep, surf.mid, surf.shallow, clamp01(cont * 1.1 + det * 0.25));
        // Cooling plates: darker patches between the cracks.
        const plate = fbmDetail(dx * 4 + o2, dy * 4, 2);
        if (plate > 0.62) { col[0] *= 0.55; col[1] *= 0.55; col[2] *= 0.6; }
        const base = world.type === 'ember' ? [255, 110, 26] : [255, 76, 34];
        const glowR = base[0] * crack + core * 255;
        const glowG = base[1] * crack + core * 208;
        const glowB = base[2] * crack + core * 120;
        img.data[i] = Math.min(255, col[0] * light + glowR * (0.35 + crack * 0.75));
        img.data[i + 1] = Math.min(255, col[1] * light + glowG * (0.3 + crack * 0.7));
        img.data[i + 2] = Math.min(255, col[2] * light + glowB * (0.25 + crack * 0.6));
        img.data[i + 3] = 255;
        continue;
      }
      if (world.type === 'forge') {
        // Refinery ground: dark rust plates in stepped tones with a
        // warm stain around the industrial complex. No lava cracks —
        // that language belongs to ember worlds alone.
        const plate = Math.floor(clamp01(cont * 1.15 + det * 0.3) * 5) / 5;
        col = mix3(surf.deep, surf.mid, surf.shallow, clamp01(plate + det * 0.16));
        const hd = Math.hypot(dx - anchors.forge.x, dy - anchors.forge.y);
        const stain = clamp01(1 - hd / 0.55) * 0.35;
        img.data[i] = Math.min(255, col[0] * light + 60 * stain);
        img.data[i + 1] = Math.min(255, col[1] * light + 26 * stain);
        img.data[i + 2] = Math.min(255, col[2] * light + 12 * stain);
        img.data[i + 3] = 255;
        continue;
      }
      if (world.type === 'tomb') {
        // Moon-grey: albedo fields only; the relief comes from craters
        // drawn after this pass.
        const tone = clamp01(cont * 0.85 + det * 0.45);
        col = mix3(surf.deep, surf.mid, surf.shallow, tone);
        img.data[i] = Math.min(255, col[0] * light + 3);
        img.data[i + 1] = Math.min(255, col[1] * light + 3);
        img.data[i + 2] = Math.min(255, col[2] * light + 5);
        img.data[i + 3] = 255;
        continue;
      }
      if (world.type === 'archive') {
        // A banded parchment world, like the reference: horizontal bands
        // with turbulent wavy edges, running through the parchment ramp.
        const warpB = fbmDetail(dx * 3 + o3, dy * 3, 2);
        const band = 0.5 + 0.5 * Math.sin(dy * 8.5 + (warpB - 0.5) * 5.5 + cont * 2.2);
        const tone = clamp01(band * 0.3 + cont * 0.52 + det * 0.2);
        col = mix3(surf.deep, surf.mid, surf.shallow, tone);
        img.data[i] = Math.min(255, col[0] * light);
        img.data[i + 1] = Math.min(255, col[1] * light);
        img.data[i + 2] = Math.min(255, col[2] * light);
        img.data[i + 3] = 255;
        continue;
      }
      // Land-and-sea worlds (ocean, garden).
      const land = cont > (world.type === 'garden' ? 0.45 : 0.52);
      if (land && world.type === 'garden') {
        // Terraced canopy: the land field quantised into contour
        // steps reads as terraced planting; pale clearings where the
        // detail field crests are habitat meadows.
        const stepIdx = Math.floor(clamp01((cont - 0.45) * 2.6) * 6);
        const steps = stepIdx / 6;
        col = mix3(surf.landLow, surf.landHigh, surf.landHigh, clamp01(steps + det * 0.2));
        if (stepIdx % 2 === 1) { col[0] *= 0.8; col[1] *= 0.84; col[2] *= 0.8; }
        if (det > 0.7) col = [176, 214, 116];
      } else if (land) {
        col = mix3(surf.landLow, surf.landHigh, surf.landHigh, clamp01((cont - 0.52) * 2.4 + det * 0.35));
      } else {
        col = mix3(surf.deep, surf.mid, surf.shallow, clamp01(cont * 1.7 + det * 0.2));
      }
      // Polar caps on the living worlds.
      if (world.type === 'ocean' && Math.abs(dy) > 0.86 && det > 0.3) {
        col = [232, 240, 246];
      }
      let r = col[0] * light;
      let g = col[1] * light;
      let b = col[2] * light;
      // Ocean specular: a soft glint where the sea faces the light.
      if (!land && world.type === 'ocean') {
        const spec = Math.pow(diff, 18) * 90;
        r += spec; g += spec; b += spec * 1.05;
      }
      // Clouds: a swirled field laid over the lit side.
      if (surf.cloud) {
        const swirl = fbmCloud(dx * 3 + dy * 1.4 + o3, dy * 3 - dx * 0.8, 3);
        const ca = clamp01((swirl - (world.type === 'garden' ? 0.61 : 0.56)) * 3.2) * clamp01(diff * 2.4);
        r += (238 - r) * ca * 0.75;
        g += (242 - g) * ca * 0.75;
        b += (246 - b) * ca * 0.75;
      }
      // City lights: settlements clustered on the night side of
      // inhabited worlds, like the reference's lit coastlines.
      if (surf.lights && world.souls > 0 && land && diff < 0.2) {
        const cluster = fbmDetail(dx * 5 + o1, dy * 5, 2);
        const s = sparkle(x >> 1, y >> 1, seed % 7919);
        if (cluster > 0.52 && s > 0.972) {
          r += 228; g += 174; b += 88;
        }
      }
      img.data[i] = Math.min(255, r);
      img.data[i + 1] = Math.min(255, g);
      img.data[i + 2] = Math.min(255, b);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Cut the disc out of the square.
  ctx.save();
  ctx.globalCompositeOperation = 'destination-in';
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Crater relief for tomb worlds, per the moon reference: a hard black
  // shadow on the side away from the light, a bright rim on the lit
  // side, and a central peak in the big craters. Never outline circles.
  if (type.silhouette === 'cratered') {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.clip();
    // Micro craters first: grain, hundreds of tiny pits.
    for (let k = 0; k < 110; k += 1) {
      const a = rng() * Math.PI * 2;
      const rr = Math.sqrt(rng()) * R * 0.92;
      const px = cx + Math.cos(a) * rr;
      const py = cy + Math.sin(a) * rr;
      const cr = 1.5 + rng() * 3.6;
      ctx.fillStyle = 'rgba(8,8,12,0.4)';
      ctx.beginPath();
      ctx.arc(px - LX * cr * 0.3, py - LY * cr * 0.3, cr, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(230,232,238,0.35)';
      ctx.beginPath();
      ctx.arc(px + LX * cr * 0.25, py + LY * cr * 0.25, cr * 0.8, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let k = 0; k < 34; k += 1) {
      const a = rng() * Math.PI * 2;
      const rr = Math.sqrt(rng()) * R * 0.86;
      const px = cx + Math.cos(a) * rr;
      const py = cy + Math.sin(a) * rr;
      const cr = 5 + rng() * rng() * R * 0.17;
      const bowl = ctx.createRadialGradient(px, py, cr * 0.15, px, py, cr);
      bowl.addColorStop(0, 'rgba(10,10,14,0.42)');
      bowl.addColorStop(0.8, 'rgba(10,10,14,0.15)');
      bowl.addColorStop(1, 'rgba(10,10,14,0)');
      ctx.fillStyle = bowl;
      ctx.beginPath();
      ctx.arc(px, py, cr, 0, Math.PI * 2);
      ctx.fill();
      // Hard shadow inside the bowl, pooled on the anti-star side;
      // bright rim where the starlight grazes it.
      const lang2 = Math.atan2(LY, LX);
      ctx.fillStyle = 'rgba(5,5,9,0.62)';
      ctx.beginPath();
      ctx.arc(px - LX * cr * 0.22, py - LY * cr * 0.22, cr * 0.82, lang2 + Math.PI - 1.0, lang2 + Math.PI + 1.0);
      ctx.lineTo(px, py);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(238,240,246,0.65)';
      ctx.lineWidth = Math.max(1.2, cr * 0.11);
      ctx.beginPath();
      ctx.arc(px, py, cr * 0.94, lang2 - 0.85, lang2 + 0.85);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(8,8,12,0.6)';
      ctx.beginPath();
      ctx.arc(px, py, cr * 0.94, lang2 + Math.PI - 0.65, lang2 + Math.PI + 0.65);
      ctx.stroke();
      // Central peak in the hero craters.
      if (cr > R * 0.1) {
        ctx.fillStyle = 'rgba(196,198,206,0.85)';
        ctx.beginPath();
        ctx.moveTo(px - cr * 0.16, py + cr * 0.14);
        ctx.lineTo(px, py - cr * 0.2);
        ctx.lineTo(px + cr * 0.16, py + cr * 0.14);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(5,5,9,0.5)';
        ctx.beginPath();
        ctx.moveTo(px, py - cr * 0.2);
        ctx.lineTo(px + cr * 0.16, py + cr * 0.14);
        ctx.lineTo(px + cr * 0.02, py + cr * 0.14);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // --- Landmarks: one built structure per built world type, placed
  // from the world's anchors — the silhouette that names the type at
  // thumbnail size, identical on every visit.
  if (world.type === 'archive' || world.type === 'tomb' || world.type === 'forge' || world.type === 'ember') {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.clip();
    if (world.type === 'archive') {
      // The vault: three stepped tiers and a sealed door, lit from
      // the star side. A building, not a gas giant's bands.
      const vx = cx + anchors.vault.x * R;
      const vy = cy + anchors.vault.y * R;
      ctx.fillStyle = 'rgba(20,12,2,0.4)';
      ctx.beginPath();
      ctx.ellipse(vx, vy + R * 0.17, R * 0.36, R * 0.07, 0, 0, Math.PI * 2);
      ctx.fill();
      const tiers = [[0.68, 0], [0.52, 1], [0.36, 2]];
      for (const [wFrac, lvl] of tiers) {
        const w = R * wFrac;
        const h = R * 0.115;
        const top = vy + R * 0.16 - lvl * h;
        ctx.fillStyle = lvl === 2 ? '#7d5e2a' : '#644a20';
        ctx.fillRect(vx - w / 2, top - h, w, h);
        ctx.fillStyle = 'rgba(255,240,196,0.5)';
        ctx.fillRect(vx - w / 2, top - h, w, 2.5);
        ctx.fillStyle = 'rgba(30,20,4,0.55)';
        ctx.fillRect(vx - w / 2, top - 2, w, 2);
      }
      // Light-side wash: the star-facing half of the vault is brighter.
      ctx.fillStyle = 'rgba(255,244,205,0.16)';
      const lw = R * 0.68;
      if (LX < 0) ctx.fillRect(vx - lw / 2, vy - R * 0.19, lw / 2, R * 0.36);
      else ctx.fillRect(vx, vy - R * 0.19, lw / 2, R * 0.36);
      // The door: dark, sealed, with one gold slit of light.
      ctx.fillStyle = '#120b04';
      ctx.fillRect(vx - R * 0.055, vy + R * 0.01, R * 0.11, R * 0.15);
      ctx.fillStyle = '#ffd65a';
      ctx.fillRect(vx - 1, vy + R * 0.015, 2, R * 0.145);
      // Dome and beacon on the top tier.
      ctx.fillStyle = '#c9a24f';
      ctx.beginPath();
      ctx.arc(vx, vy - R * 0.185, R * 0.055, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = '#ffe9a8';
      ctx.beginPath();
      ctx.arc(vx, vy - R * 0.26, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    if (world.type === 'tomb') {
      // The monument: one tall obelisk among the craters, with its
      // shadow thrown away from the star.
      const mx = cx + anchors.monument.x * R;
      const my = cy + anchors.monument.y * R;
      ctx.fillStyle = 'rgba(6,6,10,0.4)';
      ctx.beginPath();
      ctx.moveTo(mx - R * 0.05, my);
      ctx.lineTo(mx + R * 0.05, my);
      ctx.lineTo(mx + R * 0.05 - LX * R * 0.3, my - LY * R * 0.3);
      ctx.lineTo(mx - R * 0.05 - LX * R * 0.3, my - LY * R * 0.3);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#1d2026';
      ctx.fillRect(mx - R * 0.11, my - R * 0.012, R * 0.22, R * 0.034);
      ctx.fillStyle = '#2b3038';
      ctx.beginPath();
      ctx.moveTo(mx - R * 0.07, my - R * 0.012);
      ctx.lineTo(mx - R * 0.032, my - R * 0.4);
      ctx.lineTo(mx + R * 0.032, my - R * 0.4);
      ctx.lineTo(mx + R * 0.07, my - R * 0.012);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(mx - R * 0.085, my - R * 0.4, R * 0.17, R * 0.032);
      ctx.fillStyle = '#454a55';
      ctx.beginPath();
      ctx.moveTo(mx, my - R * 0.44);
      ctx.lineTo(mx + R * 0.013, my - R * 0.4);
      ctx.lineTo(mx - R * 0.013, my - R * 0.4);
      ctx.closePath();
      ctx.fill();
      // The starlit edge.
      ctx.strokeStyle = 'rgba(226,232,240,0.85)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      if (LX < 0) { ctx.moveTo(mx - R * 0.07, my - R * 0.012); ctx.lineTo(mx - R * 0.032, my - R * 0.4); }
      else { ctx.moveTo(mx + R * 0.07, my - R * 0.012); ctx.lineTo(mx + R * 0.032, my - R * 0.4); }
      ctx.stroke();
      // Two broken stubs keep it company.
      ctx.fillStyle = '#2b2e36';
      ctx.fillRect(mx - R * 0.17, my - R * 0.07, R * 0.045, R * 0.07);
      ctx.fillRect(mx + R * 0.13, my - R * 0.045, R * 0.04, R * 0.045);
    }
    if (world.type === 'forge') {
      // The complex: tanks, chimneys and pipe runs — an industrial
      // silhouette, drawn dark against the rust ground.
      const fx = cx + anchors.forge.x * R;
      const fy = cy + anchors.forge.y * R;
      ctx.save();
      ctx.translate(fx, fy);
      ctx.scale(1.6, 1.6);
      ctx.translate(-fx, -fy);
      ctx.fillStyle = 'rgba(8,2,2,0.42)';
      ctx.beginPath();
      ctx.ellipse(fx, fy + R * 0.1, R * 0.3, R * 0.09, 0, 0, Math.PI * 2);
      ctx.fill();
      const tank = (tx, ty, tr, th) => {
        ctx.fillStyle = '#6e3a2c';
        ctx.fillRect(tx - tr, ty - th, tr * 2, th);
        ctx.beginPath();
        ctx.arc(tx, ty - th, tr, Math.PI, 0);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,170,120,0.5)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(tx, ty - th, tr, Math.PI * 1.15, Math.PI * 1.7);
        ctx.stroke();
      };
      tank(fx - R * 0.13, fy + R * 0.08, R * 0.055, R * 0.07);
      tank(fx + R * 0.01, fy + R * 0.1, R * 0.07, R * 0.09);
      const chimney = (tx, ty, ch) => {
        ctx.fillStyle = '#38201c';
        ctx.fillRect(tx - R * 0.017, ty - ch, R * 0.034, ch);
        ctx.fillStyle = '#a8563c';
        ctx.fillRect(tx - R * 0.02, ty - ch, R * 0.04, R * 0.012);
      };
      chimney(fx + R * 0.11, fy + R * 0.09, R * 0.21);
      chimney(fx + R * 0.18, fy + R * 0.1, R * 0.15);
      // One chimney smokes.
      for (let k = 0; k < 4; k += 1) {
        ctx.fillStyle = `rgba(168,158,150,${0.15 - k * 0.03})`;
        ctx.beginPath();
        ctx.ellipse(fx + R * 0.11 + k * R * 0.014, fy + R * 0.09 - R * 0.21 - k * R * 0.045, R * (0.02 + k * 0.011), R * (0.014 + k * 0.008), 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // Pipe runs along the ground.
      ctx.strokeStyle = '#93543a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(fx - R * 0.13, fy + R * 0.075);
      ctx.lineTo(fx + R * 0.01, fy + R * 0.095);
      ctx.lineTo(fx + R * 0.11, fy + R * 0.085);
      ctx.stroke();
      // Facility lights: small amber work lights, only where the
      // world actually holds people or fuel.
      if (world.souls > 0 || world.fuelCache > 0) {
        ctx.fillStyle = '#ffb14e';
        const dots = [[-0.13, 0.0], [-0.02, 0.03], [0.05, 0.1], [0.11, -0.02], [0.16, 0.06], [-0.07, 0.1], [0.2, 0.1], [-0.18, 0.08]];
        for (const [ox, oy] of dots) {
          ctx.beginPath();
          ctx.arc(fx + ox * R, fy + oy * R, 1.9, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }
    if (world.type === 'ember') {
      // Ash plumes: soft grey wisps leaning off the vents.
      for (const v of anchors.vents) {
        const vx = cx + v.x * R * 0.8;
        const vy = cy + v.y * R * 0.8;
        for (let k = 0; k < 4; k += 1) {
          ctx.fillStyle = `rgba(154,143,136,${0.13 - k * 0.028})`;
          ctx.beginPath();
          ctx.ellipse(vx + k * R * 0.02, vy - k * R * 0.05, R * (0.03 + k * 0.016), R * (0.02 + k * 0.01), 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = 'rgba(255,140,50,0.8)';
        ctx.beginPath();
        ctx.arc(vx, vy, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // Sphere finish: a highlight toward the light, a dark limb away from
  // it, so the disc reads as a ball at any size.
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  const sheen = ctx.createRadialGradient(cx + LX * R * 0.42, cy + LY * R * 0.44, R * 0.08, cx, cy, R * 1.3);
  sheen.addColorStop(0, 'rgba(255,248,226,0.34)');
  sheen.addColorStop(0.4, 'rgba(255,248,226,0.05)');
  sheen.addColorStop(0.78, 'rgba(3,5,16,0.12)');
  sheen.addColorStop(1, 'rgba(2,3,12,0.6)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, size, size);
  ctx.restore();

  // Forge spires: shaded rock teeth on the silhouette.
  if (type.silhouette === 'spiked' && world.type !== 'forge') {
    for (let k = 0; k < 15; k += 1) {
      const a = (k / 15) * Math.PI * 2 + rng() * 0.24;
      const h = R * (0.1 + rng() * 0.17);
      const bx = cx + Math.cos(a) * R * 0.97;
      const by = cy + Math.sin(a) * R * 0.97;
      const tx = cx + Math.cos(a) * (R + h);
      const ty = cy + Math.sin(a) * (R + h);
      const px2 = cx + Math.cos(a + 0.1) * R * 0.97;
      const py2 = cy + Math.sin(a + 0.1) * R * 0.97;
      ctx.fillStyle = '#17090b';
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(tx, ty);
      ctx.lineTo(px2, py2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,120,70,0.35)';
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(tx, ty);
      ctx.lineTo(cx + Math.cos(a + 0.05) * R * 0.97, cy + Math.sin(a + 0.05) * R * 0.97);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Atmosphere rim: a thin lit edge plus a faint outer halo.
  ctx.save();
  const halo = ctx.createRadialGradient(cx, cy, R * 0.98, cx, cy, R * 1.1);
  halo.addColorStop(0, 'rgba(0,0,0,0)');
  halo.addColorStop(0.55, `rgba(${STAR_RIM[0]},${STAR_RIM[1]},${STAR_RIM[2]},0.17)`);
  halo.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, size, size);
  ctx.beginPath();
  ctx.arc(cx, cy, R - 1, 0, Math.PI * 2);
  ctx.strokeStyle = type.cloud;
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = 4;
  ctx.stroke();
  // The bright limb: the rim blazes where the light grazes it, like the
  // cyan edge on the Earth reference. Centred on the light's direction.
  const lang = Math.atan2(LY, LX);
  ctx.globalAlpha = 0.22;
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.arc(cx, cy, R - 1, lang - 1.15, lang + 1.15);
  ctx.stroke();
  ctx.globalAlpha = 0.9;
  ctx.lineWidth = 3;
  ctx.strokeStyle = world.type === 'ocean' ? '#8fe3ff' : type.cloud;
  ctx.beginPath();
  ctx.arc(cx, cy, R - 1, lang - 1.15, lang + 1.15);
  ctx.stroke();
  ctx.restore();

  // Ring, front half: the part of the ring that passes in front of the
  // disc, clipped to the ring's own lower half in ring space.
  let front = null;
  if (ringed) {
    front = document.createElement('canvas');
    front.width = size;
    front.height = size;
    const fx2 = front.getContext('2d');
    fx2.save();
    fx2.translate(cx, cy);
    fx2.rotate(-0.42);
    fx2.beginPath();
    fx2.rect(-R * 1.9, 0, R * 3.8, R * 1.2);
    fx2.clip();
    strokeRing(fx2);
    fx2.restore();
  }
  return { main, front };
}

export function getPlanetSprite(world) {
  const key = `w${world.id}`;
  let sprite = planetSprites.get(key);
  if (!sprite) {
    sprite = paintPlanetSprite(world);
    planetSprites.set(key, sprite);
  }
  return sprite;
}

// The taken variant of a world's face: the same painted sprite run
// through a controlled desaturation and darkening, built once and
// cached. A world the wave has taken keeps its silhouette and its
// geography — it reads as drained of colour, not as vanished.
const takenSprites = new Map();

function getTakenSprite(world) {
  const key = `w${world.id}`;
  let c = takenSprites.get(key);
  if (!c) {
    const base = getPlanetSprite(world).main;
    c = document.createElement('canvas');
    c.width = base.width;
    c.height = base.height;
    const tctx = c.getContext('2d');
    tctx.drawImage(base, 0, 0);
    const img = tctx.getImageData(0, 0, c.width, c.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] === 0) continue;
      const lum = 0.35 * d[i] + 0.45 * d[i + 1] + 0.2 * d[i + 2];
      d[i] = (lum * 0.78 + d[i] * 0.22) * 0.78;
      d[i + 1] = (lum * 0.78 + d[i + 1] * 0.22) * 0.78;
      d[i + 2] = (lum * 0.78 + d[i + 2] * 0.22) * 0.82;
    }
    tctx.putImageData(img, 0, 0);
    takenSprites.set(key, c);
  }
  return c;
}

// Renderer-local: when each world was first seen taken, so the wave's
// passing can leave a brief sweeping trace and then settle. Visual
// bookkeeping only — no game state is read or written here beyond
// the world's existing state field.
const takenFxAt = new Map();

// The detail layer: fine structure painted from the SAME seed, fields
// and anchors as the base face, on a transparent canvas of the same
// size. drawWorld fades it in as the disc grows on screen — approaching
// a world reveals more of it; nothing is ever re-randomised.
const detailSprites = new Map();

function paintDetailSprite(world) {
  const base = getPlanetSprite(world);
  const size = base.main.width;
  const cx = size / 2;
  const cy = size / 2;
  const R = 240;
  const seed = hashString(`${world.name}|${world.id}|${world.type}`);
  const rng = mulberry32(seed);
  const fbmLand = makeValueNoise(seed % 100000);
  const fbmDetail = makeValueNoise((seed >>> 3) % 100000 + 7);
  const o1 = rng() * 40;
  const o2 = rng() * 40;
  const o3 = rng() * 40;
  const wl = Math.hypot(world.x, world.y) || 1;
  const LX = -world.x / wl;
  const LY = -world.y / wl;
  const L = [LX, LY, 0.62];
  const anchors = landmarkAnchors(world);
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.clip();
  const diffAt = (dx, dy) => {
    const nz = Math.sqrt(Math.max(0, 1 - dx * dx - dy * dy));
    return Math.max(0, dx * L[0] + dy * L[1] + nz * L[2]);
  };
  if ((world.type === 'ocean' || world.type === 'garden') && world.souls > 0) {
    // Denser settlement lights on the night side, same fields as base.
    for (let gy = -R; gy < R; gy += 3) {
      for (let gx = -R; gx < R; gx += 3) {
        const dx = gx / R;
        const dy = gy / R;
        if (dx * dx + dy * dy > 0.96) continue;
        const landScale = world.type === 'garden' ? 1.85 : 2.3;
      const cont = fbmLand(dx * landScale + o1, dy * landScale + o2, 3);
        if (cont <= 0.52) continue;
        if (diffAt(dx, dy) >= 0.22) continue;
        const cluster = fbmDetail(dx * 5 + o1, dy * 5, 2);
        const sp = sparkle((cx + gx) >> 1, (cy + gy) >> 1, (seed % 7919) + 31);
        if (cluster > 0.5 && sp > 0.9) {
          ctx.fillStyle = 'rgba(255,196,110,0.9)';
          ctx.fillRect(cx + gx, cy + gy, 1.7, 1.7);
        }
      }
    }
  }
  if (world.type === 'garden') {
    // Habitat domes: pale shells seated on the land.
    for (let gy = -R; gy < R; gy += 26) {
      for (let gx = -R; gx < R; gx += 26) {
        const dx = gx / R;
        const dy = gy / R;
        if (dx * dx + dy * dy > 0.8) continue;
        const landScale = world.type === 'garden' ? 1.85 : 2.3;
      const cont = fbmLand(dx * landScale + o1, dy * landScale + o2, 3);
        const det = fbmDetail(dx * 6.5 + o3, dy * 6.5, 2);
        if (cont > 0.56 && det > 0.62 && diffAt(dx, dy) > 0.25) {
          ctx.fillStyle = 'rgba(226,244,196,0.5)';
          ctx.beginPath();
          ctx.arc(cx + gx, cy + gy, 4.6, Math.PI, 0);
          ctx.fill();
          ctx.fillStyle = 'rgba(120,160,80,0.6)';
          ctx.fillRect(cx + gx - 4.6, cy + gy, 9.2, 1.4);
        }
      }
    }
  }
  if (world.type === 'archive') {
    // Vault seams and a warmer door glow.
    const vx = cx + anchors.vault.x * R;
    const vy = cy + anchors.vault.y * R;
    ctx.strokeStyle = 'rgba(40,28,6,0.5)';
    ctx.lineWidth = 1.2;
    for (const fx2 of [-0.2, -0.07, 0.07, 0.2]) {
      ctx.beginPath();
      ctx.moveTo(vx + fx2 * R, vy - R * 0.19);
      ctx.lineTo(vx + fx2 * R, vy + R * 0.16);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,214,90,0.35)';
    ctx.fillRect(vx - R * 0.045, vy + R * 0.015, R * 0.09, R * 0.145);
    ctx.fillStyle = '#ffe9a8';
    for (const fx2 of [-0.3, 0.3]) {
      ctx.beginPath();
      ctx.arc(vx + fx2 * R, vy + R * 0.1, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (world.type === 'ember') {
    // Micro crack branches near the vents.
    ctx.strokeStyle = 'rgba(255,120,40,0.55)';
    ctx.lineWidth = 1.1;
    for (const v of anchors.vents) {
      const vx = cx + v.x * R * 0.8;
      const vy = cy + v.y * R * 0.8;
      for (let k = 0; k < 7; k += 1) {
        const a = sparkle(k * 3, 11, seed % 541) * Math.PI * 2;
        const len = 6 + sparkle(k, 7, seed % 389) * 13;
        ctx.beginPath();
        ctx.moveTo(vx, vy);
        ctx.lineTo(vx + Math.cos(a) * len, vy + Math.sin(a) * len);
        ctx.stroke();
      }
    }
  }
  if (world.type === 'tomb') {
    // Fine crater grain.
    for (let k = 0; k < 130; k += 1) {
      const a = rng() * Math.PI * 2;
      const rr = Math.sqrt(rng()) * R * 0.94;
      const px = cx + Math.cos(a) * rr;
      const py = cy + Math.sin(a) * rr;
      const cr = 0.8 + rng() * 1.8;
      ctx.fillStyle = 'rgba(8,8,12,0.35)';
      ctx.beginPath();
      ctx.arc(px - LX * cr * 0.3, py - LY * cr * 0.3, cr, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (world.type === 'forge' && (world.souls > 0 || world.fuelCache > 0)) {
    // Extra work lights sprinkled over the complex apron.
    const fx = cx + anchors.forge.x * R;
    const fy = cy + anchors.forge.y * R;
    ctx.fillStyle = 'rgba(255,177,78,0.85)';
    for (let k = 0; k < 16; k += 1) {
      const ox = (sparkle(k, 3, seed % 673) - 0.5) * 0.55;
      const oy = (sparkle(5, k, seed % 673) - 0.5) * 0.3;
      ctx.beginPath();
      ctx.arc(fx + ox * R, fy + oy * R + R * 0.05, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
  return c;
}

export function getDetailSprite(world) {
  const key = `w${world.id}`;
  let sprite = detailSprites.get(key);
  if (!sprite) {
    sprite = paintDetailSprite(world);
    detailSprites.set(key, sprite);
  }
  return sprite;
}

function drawWorld(ctx, ship, world, showLabels, target, timeSec) {
  const p = projectToScreen(ship, world.x, world.y);
  if (!p.visible) return;
  const radius = PLANET_RADIUS[world.type] * p.scale;
  if (radius < 2) return;
  const sprite = getPlanetSprite(world);
  const alpha = clamp01(0.35 + p.scale * 0.9);
  const taken = world.state === 'taken';
  const effAlpha = taken ? alpha * 0.8 : alpha;
  // The sprite's disc is 480 of its canvas width; the box follows the
  // canvas so ringed worlds (wider canvas) keep their true geometry.
  const box = radius * (sprite.main.width / 240);
  // The face's terminator is baked in the map frame (light from the
  // world's own direction to the star). Rotate the face so that baked
  // direction lands on the star's PROJECTED direction for this
  // camera: as the ship turns, the light on the disc turns with the
  // sky. The star sits at the sector origin.
  let faceRot = 0;
  if (world.x !== 0 || world.y !== 0) {
    const relX = -world.x;
    const relY = -world.y;
    const fA = Math.cos(ship.angle);
    const fB = Math.sin(ship.angle);
    const lat = relX * -fB + relY * fA;
    const fwd = relX * fA + relY * fB;
    const screenAng = Math.atan2(-fwd * DEPTH_SQUEEZE, lat);
    const bakeAng = Math.atan2(relY, relX);
    faceRot = screenAng - bakeAng;
  }
  if (world.state !== 'taken') {
    // A near-opaque backing disc under a living world's face: bright
    // effects behind it — above all the supernova wall's flare — are
    // dimmed over the disc, so the surface and its label stay
    // readable when the wall crosses the view. Taken worlds keep
    // their drained, shadowed treatment instead.
    ctx.save();
    ctx.fillStyle = 'rgba(5,7,16,0.88)';
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius * 0.995, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.save();
  ctx.globalAlpha = effAlpha;
  ctx.translate(p.x, p.y);
  ctx.rotate(faceRot);
  ctx.drawImage(taken ? getTakenSprite(world) : sprite.main, -box / 2, -box / 2, box, box);
  if (sprite.front) ctx.drawImage(sprite.front, -box / 2, -box / 2, box, box);
  // Detail reveals itself as the disc grows: full by ~190 px radius.
  const detailAlpha = taken ? 0 : clamp01((radius - 80) / 110);
  if (detailAlpha > 0.01) {
    ctx.globalAlpha = effAlpha * detailAlpha;
    ctx.drawImage(getDetailSprite(world), -box / 2, -box / 2, box, box);
  }
  ctx.restore();
  if (taken) {
    // The wave's shadow lies on the star side of the disc — the side
    // the wall came from — and for the first moments after a world is
    // seen taken, a dark band sweeps across the face and settles.
    // No explosion, no new damage: the world is simply behind the wall.
    if (!takenFxAt.has(world.id)) takenFxAt.set(world.id, timeSec);
    const fxAge = timeSec - takenFxAt.get(world.id);
    const relX = -world.x;
    const relY = -world.y;
    const fA = Math.cos(ship.angle);
    const fB = Math.sin(ship.angle);
    const lat = relX * -fB + relY * fA;
    const fwd = relX * fA + relY * fB;
    const sAng = Math.atan2(-fwd * DEPTH_SQUEEZE, lat);
    const sx = Math.cos(sAng);
    const sy = Math.sin(sAng);
    ctx.save();
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
    ctx.clip();
    const shx = p.x + sx * radius * 0.55;
    const shy = p.y + sy * radius * 0.55;
    const shg = ctx.createRadialGradient(shx, shy, 0, shx, shy, radius * 1.25);
    shg.addColorStop(0, 'rgba(6,4,10,0.55)');
    shg.addColorStop(1, 'rgba(6,4,10,0)');
    ctx.fillStyle = shg;
    ctx.fillRect(p.x - radius, p.y - radius, radius * 2, radius * 2);
    if (fxAge < 1.4) {
      const k = fxAge / 1.4;
      ctx.translate(p.x, p.y);
      ctx.rotate(sAng);
      const bx = -radius * 1.25 + k * radius * 2.5;
      const bg = ctx.createLinearGradient(bx, 0, bx + radius * 0.55, 0);
      bg.addColorStop(0, 'rgba(8,5,12,0)');
      bg.addColorStop(0.5, `rgba(8,5,12,${0.5 * (1 - k)})`);
      bg.addColorStop(1, 'rgba(8,5,12,0)');
      ctx.fillStyle = bg;
      ctx.fillRect(bx, -radius * 1.3, radius * 0.55, radius * 2.6);
    }
    ctx.restore();
  }
  if (world.state === 'lit') {
    // A lit world carries a thin gold halo: it is saved, and it shows.
    ctx.save();
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = '#ffd65a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius + 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  if (world.state === 'scanned') {
    // The scanned mark: four cyan corner brackets. Segmented and
    // angular on purpose — it must never read as a planet ring, the
    // ship's ring, or the gold target diamond.
    const br = radius + 12;
    const arm = Math.max(9, Math.min(30, radius * 0.3));
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = '#46e0ff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (const [cx, cy, dx, dy] of [[-1, -1, 1, 1], [1, -1, -1, 1], [1, 1, -1, -1], [-1, 1, 1, -1]]) {
      const x = p.x + cx * br * 0.72;
      const y = p.y + cy * br * 0.72;
      ctx.moveTo(x + dx * arm, y);
      ctx.lineTo(x, y);
      ctx.lineTo(x, y + dy * arm);
    }
    ctx.stroke();
    ctx.restore();
  }
  // The active target wears a pulsing gold diamond — one marker, one
  // meaning, matched by the TARGET line in the HUD.
  if (target && world === target) {
    const pulse = 1 + 0.1 * Math.sin(timeSec * 4.2);
    const dr = (radius + 15) * pulse;
    ctx.save();
    ctx.strokeStyle = '#ffd65a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - dr);
    ctx.lineTo(p.x + dr * 0.62, p.y);
    ctx.lineTo(p.x, p.y + dr);
    ctx.lineTo(p.x - dr * 0.62, p.y);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }
  // Name label for worlds close enough to read — play screen only, so the
  // title and end screens keep their own text clean.
  if (showLabels && p.scale > 0.45 && radius > 26) {
    let labelY = p.y - radius - (target && world === target ? 52 : 30);
    const onDisc = labelY < 136;
    if (onDisc) labelY = p.y - radius * 0.52;
    ctx.save();
    ctx.textAlign = 'center';
    const nameText = world.name.toUpperCase();
    const subText = `${WORLD_TYPES[world.type].label} · ${world.ring}`;
    if (onDisc) {
      ctx.font = 'bold 15px monospace';
      const w = Math.max(ctx.measureText(nameText).width, ctx.measureText(subText).width) + 18;
      ctx.fillStyle = 'rgba(4,6,16,0.72)';
      ctx.fillRect(p.x - w / 2, labelY - 14, w, 38);
    }
    ctx.font = 'bold 15px monospace';
    ctx.fillStyle = 'rgba(232,236,244,0.92)';
    ctx.fillText(nameText, p.x, labelY);
    ctx.font = '12px monospace';
    ctx.fillStyle = '#ffd98a';
    ctx.fillText(subText, p.x, labelY + 18);
    ctx.restore();
  }
}

// --- The supernova wall ---------------------------------------------------
// Layered, not stroked flat: a deep burning body, tongues of flame licking
// outward, bright cores, drifting embers, and smoke on the consumed side.

const flameBlobs = [];
{
  const rng = mulberry32(31337);
  for (let i = 0; i < 3; i += 1) {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const bctx = c.getContext('2d');
    const g = bctx.createRadialGradient(64, 64, 2, 64, 64, 62);
    if (i === 0) {
      g.addColorStop(0, 'rgba(255,96,26,0.55)');
      g.addColorStop(0.6, 'rgba(214,48,14,0.28)');
      g.addColorStop(1, 'rgba(160,20,6,0)');
    } else if (i === 1) {
      g.addColorStop(0, 'rgba(255,166,54,0.8)');
      g.addColorStop(0.55, 'rgba(255,110,26,0.4)');
      g.addColorStop(1, 'rgba(230,60,10,0)');
    } else {
      g.addColorStop(0, 'rgba(255,236,170,0.95)');
      g.addColorStop(0.5, 'rgba(255,196,84,0.55)');
      g.addColorStop(1, 'rgba(255,140,40,0)');
    }
    bctx.fillStyle = g;
    bctx.fillRect(0, 0, 128, 128);
    flameBlobs.push(c);
    void rng;
  }
}

const embers = [];
{
  const rng = mulberry32(777);
  for (let i = 0; i < 46; i += 1) {
    embers.push({ aOff: range(rng, -1.4, 1.4), ph: rng(), speed: range(rng, 0.5, 1.4), size: range(rng, 1.5, 3.6) });
  }
}

function drawSupernovaWall(ctx, ship, wall, timeSec) {
  const shipR = Math.hypot(ship.x, ship.y);
  const countdown = Math.max(0, (shipR - wall.radius) / wall.speed);
  const baseAngle = Math.atan2(ship.y, ship.x);
  const starP = projectToScreen(ship, 0, 0);
  const points = [];
  for (let a = baseAngle - 1.5; a <= baseAngle + 1.5; a += 0.012) {
    const x = Math.cos(a) * wall.radius;
    const y = Math.sin(a) * wall.radius;
    const p = projectToScreen(ship, x, y);
    if (p.visible) {
      // The edge boils: displace each point along the screen direction
      // away from the star, so the front undulates instead of running
      // as one smooth ribbon.
      let ux = p.x - starP.x;
      let uy = p.y - starP.y;
      const ul = Math.hypot(ux, uy) || 1;
      ux /= ul;
      uy /= ul;
      const boil = Math.sin(a * 22 + timeSec * 1.35) * 11 + Math.sin(a * 47 - timeSec * 2.15) * 6.5;
      p.x += ux * boil * p.scale;
      p.y += uy * boil * p.scale;
      points.push({ ...p, wx: x, wy: y });
    }
  }
  if (points.length < 2) return;
  const midScale = points[Math.floor(points.length / 2)].scale;

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // Smoke on the consumed side: dark soft blobs leaning toward the star.
  ctx.globalAlpha = 1;
  for (let i = 0; i < points.length; i += 4) {
    const p = points[i];
    const toStarX = starP.x - p.x;
    const toStarY = starP.y - p.y;
    const tl = Math.hypot(toStarX, toStarY) || 1;
    const wob = Math.sin(i * 1.7 + timeSec * 0.6) * 12;
    const sx = p.x + (toStarX / tl) * 60 * p.scale + wob;
    const sy = p.y + (toStarY / tl) * 60 * p.scale;
    const r = Math.max(8, 150 * p.scale);
    const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, r);
    g.addColorStop(0, 'rgba(24,10,10,0.34)');
    g.addColorStop(1, 'rgba(24,10,10,0)');
    ctx.fillStyle = g;
    ctx.fillRect(sx - r, sy - r, r * 2, r * 2);
  }
  // The burning body: continuous strokes, deep red out to bright core.
  // The front's face: a shaded shoulder on the side that faces the
  // ship (away from the star), so the wall reads as a boundary with
  // a body — a looming face — and not as a weightless line of light.
  const shoulder = (h, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i].x, points[i].y);
    for (let i = points.length - 1; i >= 0; i -= 1) {
      const p = points[i];
      let dx = p.x - starP.x;
      let dy = p.y - starP.y;
      const dl = Math.hypot(dx, dy) || 1;
      const hh = h * p.scale;
      ctx.lineTo(p.x + (dx / dl) * hh, p.y + (dy / dl) * hh);
    }
    ctx.closePath();
    ctx.fill();
  };
  shoulder(190, 'rgba(120,26,7,0.13)');
  shoulder(95, 'rgba(168,48,12,0.13)');
  // The burning body, drawn segment by segment: each segment takes
  // its width and strength from ITS OWN projected scale, so the
  // parts of the front nearest the ship burn thickest and brightest
  // while the far ends taper away — the projected curve reads as a
  // curved front receding in depth, never a uniform laser line.
  // (The outer bands keep the ~30% softer bloom of the Prompt 6
  // polish; the narrow core keeps its full strength.)
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const band = (width, rgb, baseAlpha) => {
    for (let i = 1; i < points.length; i += 1) {
      const p = points[i];
      const rel = clamp01(0.3 + 0.85 * (p.scale / Math.max(0.05, midScale)));
      ctx.strokeStyle = `rgba(${rgb},${(baseAlpha * rel).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.5, width * p.scale);
      ctx.beginPath();
      ctx.moveTo(points[i - 1].x, points[i - 1].y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }
  };
  band(400, '150,26,6', 0.13);
  band(268, '214,52,12', 0.23);
  band(168, '255,96,26', 0.42);
  band(88, '255,150,50', 0.62);
  // Flame volume: layered blobs boiling along the edge, additive so the
  // colours stack into heat instead of sitting on top of each other.
  ctx.globalCompositeOperation = 'lighter';
  const blobLayer = (step, sprite, baseR, jitter, speed) => {
    for (let i = 0; i < points.length; i += step) {
      const p = points[i];
      const n = Math.sin(i * 0.37 + timeSec * speed) * 0.5 + Math.sin(i * 0.11 - timeSec * speed * 0.6) * 0.5;
      const r = Math.max(3, baseR * p.scale * (1 + jitter * n));
      ctx.drawImage(sprite, p.x - r, p.y - r * (0.8 + 0.3 * n), r * 2, r * 2);
    }
  };
  blobLayer(2, flameBlobs[0], 118, 0.35, 1.7);
  blobLayer(3, flameBlobs[1], 92, 0.45, 2.3);
  blobLayer(5, flameBlobs[2], 44, 0.5, 3.1);
  // Tongues: elongated flames licking away from the star, outward.
  for (let i = 1; i < points.length; i += 6) {
    const p = points[i];
    let dx = p.x - starP.x;
    let dy = p.y - starP.y;
    const dl = Math.hypot(dx, dy) || 1;
    dx /= dl;
    dy /= dl;
    const len = Math.max(6, 130 * p.scale * (0.7 + 0.5 * Math.sin(i * 0.53 + timeSec * 2.6)));
    const wid = len * 0.34;
    const tipX = p.x + dx * len;
    const tipY = p.y + dy * len;
    const grad = ctx.createLinearGradient(p.x, p.y, tipX, tipY);
    grad.addColorStop(0, 'rgba(255,178,64,0.75)');
    grad.addColorStop(0.6, 'rgba(255,110,26,0.4)');
    grad.addColorStop(1, 'rgba(255,80,16,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(p.x - dy * wid, p.y + dx * wid);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(p.x + dy * wid, p.y - dx * wid);
    ctx.closePath();
    ctx.fill();
  }
  // Embers thrown off the front, drifting outward and fading.
  ctx.fillStyle = '#ffc46b';
  for (const e of embers) {
    const life = (timeSec * 0.14 * e.speed + e.ph) % 1;
    const a = baseAngle + e.aOff;
    const rr = wall.radius + life * 700;
    const p = projectToScreen(ship, Math.cos(a) * rr, Math.sin(a) * rr);
    if (!p.visible) continue;
    ctx.globalAlpha = (1 - life) * 0.85;
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(0.7, e.size * p.scale), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  ctx.globalAlpha = 1;
  // Heat haze at the screen edge when the wall is close.
  if (countdown < 90) {
    const urgency = 1 - countdown / 90;
    const grad = ctx.createRadialGradient(640, 360, 240, 640, 360, 720);
    grad.addColorStop(0, 'rgba(255,60,10,0)');
    grad.addColorStop(1, `rgba(255,60,10,${0.19 * urgency})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  }
}

// --- The dying star and the escape gate -------------------------------------

function drawStar(ctx, ship, sector, showLabels) {
  const p = projectToScreen(ship, 0, 0);
  if (!p.visible) return;
  const r = Math.max(4, 190 * p.scale);
  const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3.2);
  grad.addColorStop(0, '#fff3c4');
  grad.addColorStop(0.25, sector.starHue);
  grad.addColorStop(0.6, 'rgba(255,90,40,0.35)');
  grad.addColorStop(1, 'rgba(255,90,40,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(p.x, p.y, r * 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff8e0';
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  ctx.fill();
  if (showLabels) {
    ctx.save();
    ctx.font = 'bold 14px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,233,168,0.95)';
    // The label normally rides above the disc; when that spot would
    // crowd the fixed top-left HUD (the TARGET bar's zone), the label
    // flips below the disc instead. Only the label moves.
    const above = p.y - r - 14;
    const labelY = above < 168 && p.x < 470 ? p.y + r + 22 : above;
    ctx.fillText(sector.star.toUpperCase(), p.x, labelY);
    ctx.restore();
  }
}

function drawGate(ctx, ship, sector, timeSec, showLabels) {
  const gx = Math.cos(sector.gateAngle) * GATE_RADIUS;
  const gy = Math.sin(sector.gateAngle) * GATE_RADIUS;
  const p = projectToScreen(ship, gx, gy);
  const gateOffScreen = !p.visible || p.x < -40 || p.x > VIEW_W + 40 || p.y < -40 || p.y > VIEW_H + 40;
  if (gateOffScreen) {
    // The way out must stay readable even when the gate itself is off
    // screen: a green edge chevron points along its true bearing —
    // from the projection when the gate is ahead, from the bearing
    // when it is behind the ship.
    let dx;
    let dy;
    if (p.visible) {
      dx = p.x - 640;
      dy = p.y - 360;
    } else {
      const relX = gx - ship.x;
      const relY = gy - ship.y;
      const fA = Math.cos(ship.angle);
      const fB = Math.sin(ship.angle);
      const lat = relX * -fB + relY * fA;
      const fwd = relX * fA + relY * fB;
      dx = lat;
      dy = -fwd * DEPTH_SQUEEZE;
    }
    const dl = Math.hypot(dx, dy) || 1;
    dx /= dl; dy /= dl;
    const ex = 640 + dx * 560;
    let ey = 360 + dy * 290;
    // Keep the chevron out of the top HUD band: if its edge point
    // would land behind the banner/panels, it slides to just below
    // them — the rotation still gives the gate's true bearing.
    if (ey < 100) ey = 108;
    ctx.save();
    ctx.translate(ex, ey);
    ctx.rotate(Math.atan2(dy, dx));
    ctx.strokeStyle = '#46ff9a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-8, -10);
    ctx.lineTo(8, 0);
    ctx.lineTo(-8, 10);
    ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#7dffb0';
    ctx.fillText('ESCAPE GATE', ex, ey + (dy > 0.3 ? -20 : 26));
    ctx.restore();
    return;
  }
  const r = Math.max(6, 130 * p.scale);
  const pulse = 0.75 + 0.25 * Math.sin(timeSec * 3);
  ctx.save();
  const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 2.6);
  glow.addColorStop(0, 'rgba(70,255,154,0.4)');
  glow.addColorStop(1, 'rgba(70,255,154,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(p.x, p.y, r * 2.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = pulse;
  ctx.strokeStyle = '#46ff9a';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(70,255,154,0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(p.x, p.y, r * 0.72, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(70,255,154,0.16)';
  ctx.beginPath();
  ctx.arc(p.x, p.y, r * 0.72, 0, Math.PI * 2);
  ctx.fill();
  if (showLabels) {
    ctx.font = 'bold 15px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#7dffb0';
    ctx.fillText('ESCAPE GATE', p.x, p.y - r - 12);
  }
  ctx.restore();
}

// --- The ship ---------------------------------------------------------------
// LC-47 "PETA", an industrial exploration ark seen from three-quarters
// behind: bow receding up-left, stern and engines near at lower-right.
// Built in its own axis frame (u along the hull toward the bow, v
// across) and placed by ONE transform — anchor, banking, shake, axis —
// so every part, the beam emitter included, moves as one ship. Hull
// detail follows the hull: section seams ring the stations, seams run
// along the taper, windows sit on the lit face. No random scatter.
//
// Tunable placement (Prompt 4): SHIP_TUNE.scale grows or shrinks the
// whole ship around its anchor (SHIP_DRAW_X/Y in config.js); the axis
// angle is the bow's screen direction. The projection is NOT touched.

const SHIP_AXIS = -2.85; // bow direction on screen: up and to the left
const SHIP_TUNE = { scale: 0.80 };
const RING_R = 94;
const SHIP_BELLS = [
  { v: -44, r: 20 },
  { v: 20, r: 28 },
  { v: 52, r: 22 },
];

// Hull radius at station u (bow-positive). The ring zone (-25..25) is
// drawn by the ring passes, not by this profile.
function hullRadiusAt(u) {
  const stations = [[-150, 76], [-25, 82], [25, 80], [150, 42]];
  for (let i = 0; i < stations.length - 1; i += 1) {
    const [u0, r0] = stations[i];
    const [u1, r1] = stations[i + 1];
    if (u >= u0 && u <= u1) return r0 + (r1 - r0) * ((u - u0) / (u1 - u0));
  }
  return u < 0 ? 78 : 42;
}

// The beam emitter's place in the ship's own frame, solved from the
// approved screen point: on a straight pose it lands EXACTLY on
// (SHIP_EMITTER_X, SHIP_EMITTER_Y). It is a sensor blister on the bow
// hull's camera-facing surface, just past the ring.
const EMITTER_LOCAL = (() => {
  const ox = (SHIP_EMITTER_X - SHIP_DRAW_X) / SHIP_TUNE.scale;
  const oy = (SHIP_EMITTER_Y - SHIP_DRAW_Y) / SHIP_TUNE.scale;
  const c = Math.cos(-SHIP_AXIS);
  const s = Math.sin(-SHIP_AXIS);
  return { x: ox * c - oy * s, y: ox * s + oy * c };
})();

// Where the drawn emitter sits on screen right now — the same transform
// drawShip applies (anchor, banking, harvest shake, axis), computed in
// plain math so the beam can start from the emitter itself instead of a
// fixed screen point that the ship would leave behind when it banks.
export function shipEmitterScreen(ship, harvest, timeSec) {
  const shake = harvest && harvest.channelWorld ? Math.sin(timeSec * 31) * 1.6 : 0;
  const ca = Math.cos(SHIP_AXIS);
  const sa = Math.sin(SHIP_AXIS);
  const rx = (EMITTER_LOCAL.x * ca - EMITTER_LOCAL.y * sa) * SHIP_TUNE.scale + shake;
  const ry = (EMITTER_LOCAL.x * sa + EMITTER_LOCAL.y * ca) * SHIP_TUNE.scale;
  const cb = Math.cos(ship.banking);
  const sb = Math.sin(ship.banking);
  return {
    x: SHIP_DRAW_X + rx * cb - ry * sb,
    y: SHIP_DRAW_Y + rx * sb + ry * cb,
  };
}

export function drawShip(ctx, ship, harvest, timeSec) {
  const flicker = ship.thrusting ? 0.78 + Math.random() * 0.45 : 0.3;
  const shake = harvest.channelWorld ? Math.sin(timeSec * 31) * 1.6 : 0;
  ctx.save();
  ctx.translate(SHIP_DRAW_X, SHIP_DRAW_Y);
  ctx.rotate(ship.banking);
  ctx.translate(shake, 0);
  ctx.rotate(SHIP_AXIS);
  ctx.scale(SHIP_TUNE.scale, SHIP_TUNE.scale);

  // -- Exhaust and engine glow (behind everything) ----------------------
  const glow = ctx.createRadialGradient(-170, 0, 8, -170, 0, 190);
  glow.addColorStop(0, ship.thrusting ? 'rgba(120,200,255,0.4)' : 'rgba(120,200,255,0.14)');
  glow.addColorStop(1, 'rgba(120,200,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(-380, -200, 420, 400);
  for (const bell of SHIP_BELLS) {
    const len = (ship.thrusting ? 150 : 52) * flicker + 16;
    const grad = ctx.createLinearGradient(-152, 0, -152 - len, 0);
    grad.addColorStop(0, 'rgba(240,252,255,0.9)');
    grad.addColorStop(0.25, 'rgba(130,210,255,0.6)');
    grad.addColorStop(1, 'rgba(70,120,255,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-152, bell.v - bell.r * 0.55);
    ctx.lineTo(-152 - len, bell.v - bell.r * 0.28);
    ctx.lineTo(-152 - len, bell.v + bell.r * 0.28);
    ctx.lineTo(-152, bell.v + bell.r * 0.55);
    ctx.closePath();
    ctx.fill();
  }

  // -- Hull shading: one gradient across the hull's width, so every
  // section disc shades as a cylinder — dark underside, lit top face.
  const shade = ctx.createLinearGradient(0, -135, 0, 135);
  shade.addColorStop(0, '#11182a');
  shade.addColorStop(0.3, '#333f59');
  shade.addColorStop(0.55, '#71829f');
  shade.addColorStop(0.8, '#c3d0e4');
  shade.addColorStop(1, '#e9eff9');
  const disc = (u, r, fill) => {
    ctx.fillStyle = fill || shade;
    ctx.beginPath();
    ctx.ellipse(u, 0, r * 0.55, r, 0, 0, Math.PI * 2);
    ctx.fill();
  };

  // -- Hull sections are drawn as slabs between stations, shaded by
  // the one across-hull gradient, so the surface reads as a continuous
  // cylinder; full discs are kept only for the caps and faces.
  const slab = (u0, u1, fill) => {
    ctx.fillStyle = fill || shade;
    ctx.beginPath();
    ctx.moveTo(u0, -hullRadiusAt(u0));
    ctx.lineTo(u1, -hullRadiusAt(u1));
    ctx.lineTo(u1, hullRadiusAt(u1));
    ctx.lineTo(u0, hullRadiusAt(u0));
    ctx.closePath();
    ctx.fill();
  };

  // -- Bow section (far): slabs, bow first, the taper reads as length.
  for (let u = 148; u >= 36; u -= 8) slab(u, u - 8);
  // Section seams ring the hull at their stations.
  ctx.strokeStyle = 'rgba(10,16,30,0.4)';
  ctx.lineWidth = 1.6;
  for (const u of [126, 102, 72, 42]) {
    const r = hullRadiusAt(u);
    ctx.beginPath();
    ctx.ellipse(u, 0, r * 0.55, r, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Longitudinal seams follow the taper.
  ctx.strokeStyle = 'rgba(10,16,30,0.3)';
  ctx.lineWidth = 1.2;
  for (const f of [0.55, -0.55]) {
    ctx.beginPath();
    for (let u = 32; u <= 180; u += 12) {
      const y = hullRadiusAt(u) * f;
      if (u === 32) ctx.moveTo(u, y);
      else ctx.lineTo(u, y);
    }
    ctx.stroke();
  }
  // Nose cap and its small sensor dome.
  disc(152, 40);
  ctx.fillStyle = '#aebdd6';
  ctx.beginPath();
  ctx.ellipse(158, 0, 9, 24, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffd9a0';
  ctx.beginPath();
  ctx.arc(162, 0, 3, 0, Math.PI * 2);
  ctx.fill();

  // -- The archive ring: a structural section of the hull, wider than
  // the stern. Back pass first: the band and its stern-side face.
  for (let u = 24; u >= -24; u -= 6) disc(u, RING_R, '#14424e');
  ctx.fillStyle = '#0a141c';
  ctx.beginPath();
  ctx.ellipse(-24, 0, RING_R * 0.55, RING_R, 0, 0, Math.PI * 2);
  ctx.fill();
  // The hull itself passes through the ring: its cross-section fills
  // the face's centre in hull shading, so the glowing part reads as a
  // structural band around the hull — never an open hole.
  disc(-24, 88);
  ctx.strokeStyle = 'rgba(10,16,30,0.45)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.ellipse(-24, 0, 88 * 0.55, 88, 0, 0, Math.PI * 2);
  ctx.stroke();
  // Struts tie the band to the hull section.
  ctx.strokeStyle = '#5a6c8f';
  ctx.lineWidth = 5;
  for (const a of [0.5, 1.6, 2.7, 3.6, 4.7, 5.8]) {
    const c = Math.cos(a);
    const sn = Math.sin(a);
    ctx.beginPath();
    ctx.moveTo(-24 + c * 88 * 0.55, sn * 88);
    ctx.lineTo(-24 + c * RING_R * 0.55, sn * RING_R);
    ctx.stroke();
  }
  for (const [rr, wd, col] of [[91, 3.6, '#19e8dc']]) {
    ctx.strokeStyle = col;
    ctx.lineWidth = wd;
    ctx.beginPath();
    ctx.ellipse(-24, 0, rr * 0.55, rr, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Ticks around the ring face: structure, not decoration.
  ctx.strokeStyle = 'rgba(140,240,235,0.6)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 24; i += 1) {
    const a = (i / 24) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    ctx.beginPath();
    ctx.moveTo(-24 + c * RING_R * 0.55, s * RING_R);
    ctx.lineTo(-24 + c * (RING_R + 7) * 0.55, s * (RING_R + 7));
    ctx.stroke();
  }

  // -- Stern section: slabs from the ring to the face.
  for (let u = -28; u >= -140; u -= 8) slab(u, u - 8);
  const faceGrad = ctx.createLinearGradient(0, -76, 0, 76);
  faceGrad.addColorStop(0, '#39415a');
  faceGrad.addColorStop(1, '#161b29');
  disc(-150, 76, faceGrad);
  // Keel line and amber rim lights on the face.
  ctx.strokeStyle = 'rgba(190,205,235,0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-150, -58);
  ctx.lineTo(-150, 58);
  ctx.stroke();
  ctx.fillStyle = '#ffb14e';
  for (const v of [-70, 70]) {
    ctx.beginPath();
    ctx.arc(-150, v, 2.6, 0, Math.PI * 2);
    ctx.fill();
  }

  // -- Radiators: finned panels on the stern hull's flanks, the larger
  // on the camera side.
  const radiator = (pts, tone) => {
    ctx.fillStyle = tone;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(230,150,120,0.5)';
    ctx.lineWidth = 1.4;
    for (let i = 1; i <= 4; i += 1) {
      const t = i / 5;
      ctx.beginPath();
      ctx.moveTo(pts[0][0] + (pts[3][0] - pts[0][0]) * t, pts[0][1] + (pts[3][1] - pts[0][1]) * t);
      ctx.lineTo(pts[1][0] + (pts[2][0] - pts[1][0]) * t, pts[1][1] + (pts[2][1] - pts[1][1]) * t);
      ctx.stroke();
    }
  };
  radiator([[-142, 78], [-102, 84], [-98, 138], [-138, 132]], '#4a2320');
  radiator([[-140, -76], [-104, -82], [-108, -116], [-142, -112]], '#3a1c18');

  // -- The ring's near rim, redrawn over the stern hull's root: the
  // hull passes THROUGH the ring. Clipped to the stern side of the
  // ring's face plane.
  ctx.save();
  ctx.beginPath();
  ctx.rect(-420, -220, 396, 440);
  ctx.clip();
  for (const [rr, wd, col] of [[RING_R, 15, 'rgba(70,224,255,0.22)'], [RING_R, 7, '#19e8dc'], [86, 3, '#bffcff']]) {
    ctx.strokeStyle = col;
    ctx.lineWidth = wd;
    ctx.beginPath();
    ctx.ellipse(-24, 0, rr * 0.55, rr, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
  // Amber marker lights at the ring's widest points.
  ctx.fillStyle = '#ffb14e';
  for (const v of [-RING_R, RING_R]) {
    ctx.beginPath();
    ctx.arc(-24, v, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // -- Control tower on the stern hull, just behind the ring: a tapered
  // block, a lit window band, a dome and a comms antenna.
  const towerGrad = ctx.createLinearGradient(0, 60, 0, 135);
  towerGrad.addColorStop(0, '#232f49');
  towerGrad.addColorStop(1, '#54678c');
  ctx.fillStyle = towerGrad;
  ctx.beginPath();
  ctx.moveTo(-126, 60);
  ctx.lineTo(-80, 60);
  ctx.lineTo(-88, 112);
  ctx.lineTo(-118, 112);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#5a6c8f';
  ctx.fillRect(-120, 110, 36, 6);
  ctx.fillStyle = '#ffd9a0';
  ctx.fillRect(-116, 94, 28, 7);
  ctx.fillStyle = 'rgba(70,20,10,0.85)';
  for (let wx = -114; wx <= -92; wx += 7) ctx.fillRect(wx, 94, 2.6, 7);
  ctx.fillStyle = '#2c3850';
  ctx.beginPath();
  ctx.arc(-102, 116, 9, Math.PI, 0);
  ctx.fill();
  ctx.strokeStyle = '#8fa4c8';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(-102, 116);
  ctx.lineTo(-102, 142);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(-102, 144, 2.4, 0, Math.PI * 2);
  ctx.fill();

  // -- Lit windows on the hull's camera face, placed on the surface.
  ctx.fillStyle = 'rgba(255,217,160,0.9)';
  for (const [u, v] of [[95, 35], [120, 32], [-60, 40], [-100, 30], [55, 48]]) {
    ctx.fillRect(u, v, 4.4, 3);
  }

  // -- The beam emitter: a sensor blister on the bow hull's face, at
  // EMITTER_LOCAL — by construction exactly on (600, 490) in a straight
  // pose, and part of this transform when the ship banks.
  const pylonBase = hullRadiusAt(EMITTER_LOCAL.x) - 4;
  ctx.fillStyle = '#39496a';
  ctx.beginPath();
  ctx.moveTo(EMITTER_LOCAL.x - 5, pylonBase);
  ctx.lineTo(EMITTER_LOCAL.x + 5, pylonBase);
  ctx.lineTo(EMITTER_LOCAL.x + 2.4, EMITTER_LOCAL.y);
  ctx.lineTo(EMITTER_LOCAL.x - 2.4, EMITTER_LOCAL.y);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#39496a';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(EMITTER_LOCAL.x - 11, EMITTER_LOCAL.y - 14);
  ctx.lineTo(EMITTER_LOCAL.x + 11, EMITTER_LOCAL.y - 14);
  ctx.stroke();
  ctx.fillStyle = '#2c3850';
  ctx.beginPath();
  ctx.arc(EMITTER_LOCAL.x, EMITTER_LOCAL.y, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#8fa4c8';
  ctx.lineWidth = 2;
  ctx.stroke();
  const eg = ctx.createRadialGradient(EMITTER_LOCAL.x, EMITTER_LOCAL.y, 0.6, EMITTER_LOCAL.x, EMITTER_LOCAL.y, 6);
  eg.addColorStop(0, '#fff3c4');
  eg.addColorStop(1, '#ffb14e');
  ctx.fillStyle = eg;
  ctx.beginPath();
  ctx.arc(EMITTER_LOCAL.x, EMITTER_LOCAL.y, 6, 0, Math.PI * 2);
  ctx.fill();

  // -- Engine bells on the stern face: a triangle of three, dark
  // housings, metal lips, white-blue cores.
  for (const bell of SHIP_BELLS) {
    ctx.beginPath();
    ctx.ellipse(-152, bell.v, bell.r * 0.62, bell.r, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#14161f';
    ctx.fill();
    ctx.strokeStyle = '#8f8b81';
    ctx.lineWidth = 2.6;
    ctx.stroke();
    const core = ctx.createRadialGradient(-153, bell.v, 1, -152, bell.v, bell.r * 0.62);
    core.addColorStop(0, '#ffffff');
    core.addColorStop(0.5, '#cfeaff');
    core.addColorStop(1, 'rgba(80,140,255,0)');
    ctx.beginPath();
    ctx.ellipse(-152, bell.v, bell.r * 0.42, bell.r * 0.64, 0, 0, Math.PI * 2);
    ctx.fillStyle = core;
    ctx.fill();
  }

  ctx.restore();
}

// --- Beams ------------------------------------------------------------------

function drawBeams(ctx, ship, harvest, timeSec) {
  const target = harvest.target;
  // The scan EFFECT is visual only and obeys the same reach as the scan
  // itself: beyond SCAN_RADIUS there is no pulse and no dashed line,
  // however far the current target sits. The scan rule is untouched.
  const targetDist = target ? Math.hypot(target.x - ship.x, target.y - ship.y) : Infinity;
  if (target && target.state === 'unvisited' && targetDist <= SCAN_RADIUS) {
    const p = projectToScreen(ship, target.x, target.y);
    if (p.visible) {
      // The scan runs from the ship's visible sensor to the target's
      // actual surface: a cyan beam to the near limb, then a short
      // sweep that travels over the face. No circle around the ship —
      // the effect lives on the planet, where the scan happens.
      const e = shipEmitterScreen(ship, harvest, timeSec);
      const discR = PLANET_RADIUS[target.type] * p.scale;
      let dx = e.x - p.x;
      let dy = e.y - p.y;
      const dl = Math.hypot(dx, dy) || 1;
      dx /= dl; dy /= dl;
      const cxp = p.x + dx * discR * 0.94;
      const cyp = p.y + dy * discR * 0.94;
      ctx.save();
      ctx.strokeStyle = 'rgba(70,224,255,0.3)';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(e.x, e.y);
      ctx.lineTo(cxp, cyp);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(120,235,255,0.95)';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(e.x, e.y);
      ctx.lineTo(cxp, cyp);
      ctx.stroke();
      const ig = ctx.createRadialGradient(cxp, cyp, 0, cxp, cyp, 24);
      ig.addColorStop(0, 'rgba(170,245,255,0.9)');
      ig.addColorStop(1, 'rgba(70,224,255,0)');
      ctx.fillStyle = ig;
      ctx.beginPath();
      ctx.arc(cxp, cyp, 24, 0, Math.PI * 2);
      ctx.fill();
      // Surface sweep: segmented arcs bloom from the contact point
      // across the face, clipped to the disc, plus one dashed contour
      // being traced around the face. Both stay ON the planet.
      ctx.beginPath();
      ctx.arc(p.x, p.y, discR, 0, Math.PI * 2);
      ctx.clip();
      const mid = Math.atan2(p.y - cyp, p.x - cxp);
      for (let k = 0; k < 2; k += 1) {
        const ph = ((timeSec * 0.55 + k * 0.5) % 1);
        ctx.strokeStyle = `rgba(70,224,255,${0.85 * (1 - ph)})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(cxp, cyp, 6 + ph * discR * 1.6, mid - 1.15, mid + 1.15);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(70,224,255,0.5)';
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 7]);
      ctx.lineDashOffset = -timeSec * 24;
      ctx.beginPath();
      ctx.arc(p.x, p.y, discR * 0.6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }
  const world = harvest.channelWorld;
  if (world) {
    const p = projectToScreen(ship, world.x, world.y);
    if (p.visible) {
      // Harvest beam: gold, thick at the ship, striking the planet's face
      // off-centre so the streak reads long and diagonal, never a stub.
      // Deliberately keyed to the RING, not the type: the harvest
      // effect's geometry (beam contact, progress ring) keeps its
      // post-Prompt-4 values — the planet stage changed the disc,
      // not the effects (Denny's ruling on the Prompt 5 boundary).
      const pr = EFFECT_RADIUS[world.ring] * p.scale;
      // Contact point per the approved design: in harvest range the
      // beam strikes the face point toward the ship, offset
      // (-0.35r, +0.18r); farther out it opens to (-0.42r, +0.55r),
      // blended by forward distance so the point never jumps.
      const blend = Math.min(1, Math.max(0, (p.forward - 300) / 150));
      const tx = p.x + (-0.35 + (-0.42 + 0.35) * blend) * pr;
      const ty = p.y + (0.18 + (0.55 - 0.18) * blend) * pr;
      const wobble = Math.sin(timeSec * 17) * 3;
      const e = shipEmitterScreen(ship, harvest, timeSec);
      ctx.save();
      // A dark under-stroke keeps the gold readable on bright faces
      // (lava fields, flame light) without moving the beam: same
      // origin, same contact, same width family.
      ctx.strokeStyle = 'rgba(24,12,0,0.4)';
      ctx.lineWidth = 21;
      ctx.beginPath();
      ctx.moveTo(e.x + wobble, e.y);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,214,90,0.32)';
      ctx.lineWidth = 16;
      ctx.beginPath();
      ctx.moveTo(e.x + wobble, e.y);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      ctx.strokeStyle = '#ffd65a';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(e.x + wobble, e.y);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      // Pay rides the beam home: gold motes climbing from planet to ship.
      for (let k = 0; k < 5; k += 1) {
        const t = ((timeSec * 0.7 + k / 5) % 1);
        const mx = tx + (e.x - tx) * t;
        const my = ty + (e.y - ty) * t;
        ctx.fillStyle = `rgba(255,214,90,${0.9 - t * 0.5})`;
        ctx.beginPath();
        ctx.arc(mx, my, 4 - t * 2, 0, Math.PI * 2);
        ctx.fill();
      }
      // Channel progress ring on the world, with the same dark
      // under-stroke so the arc reads against bright backgrounds.
      ctx.strokeStyle = 'rgba(24,12,0,0.45)';
      ctx.lineWidth = 11;
      ctx.beginPath();
      ctx.arc(p.x, p.y, pr + 14, -Math.PI / 2, -Math.PI / 2 + harvest.channelProgress * Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#ffd65a';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(p.x, p.y, pr + 14, -Math.PI / 2, -Math.PI / 2 + harvest.channelProgress * Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }
  // Floating pay numbers drift up from the world they came from.
  for (const fp of harvest.floatingPays) {
    const p = projectToScreen(ship, fp.x, fp.y);
    if (!p.visible) continue;
    ctx.save();
    ctx.globalAlpha = Math.min(1, fp.life);
    ctx.font = 'bold 38px monospace';
    ctx.textAlign = 'center';
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(6,8,20,0.85)';
    ctx.strokeText(fp.text, p.x, p.y - (2.2 - fp.life) * 60);
    ctx.fillStyle = '#ffd65a';
    ctx.fillText(fp.text, p.x, p.y - (2.2 - fp.life) * 60);
    ctx.restore();
  }
}

// --- One frame ---------------------------------------------------------------

export function renderFrame(ctx, game, dt, timeSec) {
  const { ship, sector, wall, harvest } = game;
  drawNebula(ctx, game);
  drawStarfield(ctx, ship, timeSec);
  // Scene text (world names, star, gate, beam, floating pay) belongs to
  // the play screen only; the title and end screens draw their own words
  // over a clean backdrop.
  const playScreen = game.screen === 'play' || game.screen === 'paused';
  drawStar(ctx, ship, sector, playScreen);
  drawGate(ctx, ship, sector, timeSec, playScreen);
  drawSupernovaWall(ctx, ship, wall, timeSec);
  // Worlds far to near so the close ones overlap the far ones. The
  // diamond marks only a free-flight target: a world under the beam or
  // on the scan card already carries its own ring.
  const picked = pickTargetWorld(game);
  const target = (picked && picked !== harvest.channelWorld && picked !== harvest.target) ? picked : null;
  const sorted = sector.worlds.slice().sort((a, b) => {
    const da = Math.hypot(a.x - ship.x, a.y - ship.y);
    const db = Math.hypot(b.x - ship.x, b.y - ship.y);
    return db - da;
  });
  for (const world of sorted) drawWorld(ctx, ship, world, playScreen, target, timeSec);
  drawDebris(ctx, ship, dt, game);
  if (playScreen) drawBeams(ctx, ship, harvest, timeSec);
  drawShip(ctx, ship, harvest, timeSec);

  // Vignette: the frame closes in at the edges, never flat.
  const vig = ctx.createRadialGradient(640, 360, 320, 640, 360, 780);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(2,4,12,0.5)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
}
