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
import { VIEW_W, VIEW_H, FOV, SHIP_SCREEN_X, SHIP_SCREEN_Y, DEPTH_SQUEEZE, GATE_RADIUS } from './config.js';
import { mulberry32, makeValueNoise, range, hashString } from './random.js';
import { WORLD_TYPES } from './worlds.js';
import { nearestWorldInRange } from './harvest.js';

// Visual radius of a world in world units, by ring: the deeper the ring,
// the bigger the planet looms when the ship closes in.
const PLANET_RADIUS = { RIM: 240, DRIFT: 300, DEEP: 380, CORE: 480 };

// --- Chase projection -------------------------------------------------

// Project a world point into screen space from behind the ship. Forward
// distance shrinks the scale; lateral distance slides across the screen.
export function projectToScreen(ship, x, y) {
  const dx = x - ship.x;
  const dy = y - ship.y;
  const fx = Math.cos(ship.angle);
  const fy = Math.sin(ship.angle);
  const forward = dx * fx + dy * fy;
  const lateral = -dx * fy + dy * fx;
  const scale = FOV / (FOV + forward);
  return {
    x: SHIP_SCREEN_X + lateral * scale,
    y: SHIP_SCREEN_Y - forward * scale * DEPTH_SQUEEZE,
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

// --- Nebula panorama and stars -------------------------------------------
// The sky is a cylinder: a wide panorama painted once from fractal noise,
// scrolled by the ship's heading, so turning the ship turns the sky. A
// warm wash gathers on the star's side and deepens with the dive — the
// nebula is the compass, and it never carries a signal colour.

const PANO_W = 1600;
const PANO_H = 450;
const panoCanvas = document.createElement('canvas');
panoCanvas.width = PANO_W;
panoCanvas.height = PANO_H;
let panoReady = false;

function paintNebulaPanorama() {
  const ctx = panoCanvas.getContext('2d');
  const img = ctx.createImageData(PANO_W, PANO_H);
  const fbmA = makeValueNoise(1717);
  const fbmB = makeValueNoise(4243);
  const fbmC = makeValueNoise(9021);
  // Periodic sampling: each field is crossfaded with itself one period
  // earlier, weighted by x, so the panorama's right edge is its left edge.
  const wrapFbm = (fbm, uu, vv, oct, period, t) => {
    const a = fbm(uu, vv, oct);
    const b = fbm(uu - period, vv, oct);
    return a + (b - a) * t;
  };
  for (let y = 0; y < PANO_H; y += 1) {
    const v = y / PANO_H;
    for (let x = 0; x < PANO_W; x += 1) {
      const t = x / PANO_W;
      const u = t * 14;
      const n1 = wrapFbm(fbmA, u, v * 5.5, 4, 14, t);
      const n2 = wrapFbm(fbmB, u * 2.7 + 31, v * 11 + 7, 3, 37.8, t);
      const warp = wrapFbm(fbmC, u * 0.8 + 90, v * 1.7 + 3, 2, 11.2, t);
      const cloud = clamp01((n1 - 0.34) * 1.9 + (warp - 0.5) * 0.35);
      const wisp = clamp01((n2 - 0.55) * 2.6);
      const i = (y * PANO_W + x) * 4;
      // Deep space base, indigo clouds, violet bodies, magenta wisps and
      // a breath of teal in the thinnest places.
      let r = 7 + cloud * 34 + wisp * 66;
      let g = 8 + cloud * 22 + wisp * 30;
      let b = 22 + cloud * 78 + wisp * 88;
      const violet = clamp01((n1 - 0.52) * 2.2);
      r += violet * 42;
      b += violet * 30;
      const thin = clamp01((0.3 - n1) * 2.4) * clamp01((n2 - 0.4) * 2);
      g += thin * 26;
      b += thin * 30;
      img.data[i] = Math.min(255, r);
      img.data[i + 1] = Math.min(255, g);
      img.data[i + 2] = Math.min(255, b);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  // Bright knots: a few soft cores where the cloud is densest.
  const rng = mulberry32(5150);
  for (let k = 0; k < 26; k += 1) {
    const kx = rng() * PANO_W;
    const ky = rng() * PANO_H;
    const kr = 40 + rng() * 130;
    const warm = rng() < 0.3;
    const grad = ctx.createRadialGradient(kx, ky, 0, kx, ky, kr);
    grad.addColorStop(0, warm ? 'rgba(255,170,110,0.20)' : 'rgba(170,160,255,0.16)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(kx - kr, ky - kr, kr * 2, kr * 2);
  }
  panoReady = true;
}

function drawNebula(ctx, game) {
  if (!panoReady) paintNebulaPanorama();
  const { ship, dive, wall } = game;
  // Heading turns the cylinder; ship position parallaxes it a touch.
  let off = (ship.angle / (Math.PI * 2)) * PANO_W + ship.x * 0.012 + ship.y * 0.004;
  off = ((off % PANO_W) + PANO_W) % PANO_W;
  const yOff = -50 + Math.min(30, Math.hypot(ship.x, ship.y) * 0.004);
  ctx.drawImage(panoCanvas, off, 0, PANO_W - off, PANO_H, 0, yOff, PANO_W - off, VIEW_H + 100);
  if (off > 0) {
    ctx.drawImage(panoCanvas, 0, 0, off, PANO_H, PANO_W - off, yOff, off, VIEW_H + 100);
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
  grad.addColorStop(0, `rgba(255,116,44,${0.34 * heat})`);
  grad.addColorStop(0.55, `rgba(214,64,26,${0.16 * heat})`);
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

const debris = [];
{
  const rng = mulberry32(4242);
  for (let i = 0; i < 70; i += 1) {
    debris.push({
      x: range(rng, -2600, 2600), y: range(rng, -2600, 2600),
      r: range(rng, 2, 9), rot: rng() * Math.PI * 2, spin: range(rng, -0.4, 0.4),
      tone: range(rng, 0.25, 0.6),
    });
  }
}

function drawDebris(ctx, ship, dt) {
  for (const rock of debris) {
    let dx = rock.x - ship.x;
    let dy = rock.y - ship.y;
    if (dx > 2600) rock.x -= 5200;
    if (dx < -2600) rock.x += 5200;
    if (dy > 2600) rock.y -= 5200;
    if (dy < -2600) rock.y += 5200;
    rock.rot += rock.spin * dt;
    const p = projectToScreen(ship, rock.x, rock.y);
    if (!p.visible) continue;
    const r = Math.max(0.6, rock.r * p.scale);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(rock.rot);
    ctx.globalAlpha = 0.35 + 0.45 * p.scale;
    ctx.fillStyle = `rgb(${Math.round(90 * rock.tone + 40)},${Math.round(70 * rock.tone + 30)},${Math.round(60 * rock.tone + 26)})`;
    ctx.beginPath();
    ctx.moveTo(-r, -r * 0.6);
    ctx.lineTo(r * 0.7, -r);
    ctx.lineTo(r, r * 0.5);
    ctx.lineTo(-r * 0.4, r);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

// --- Planets: pre-painted sprites -----------------------------------------
// Every world's face is painted ONCE, from its own seed, and cached: the
// pattern a player sees far away is the same pattern that fills the frame
// up close. Surfaces are layered fields — continents, detail, cloud — lit
// by one fixed light so the terminator falls across every world alike.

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
    deep: [14, 62, 66], mid: [30, 110, 96], shallow: [84, 178, 140],
    landLow: [66, 148, 62], landHigh: [216, 196, 110], cloud: true, lights: true,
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

function paintPlanetSprite(world) {
  const type = WORLD_TYPES[world.type];
  const surf = SURFACES[world.type];
  const size = SPRITE;
  const cx = size / 2;
  const cy = size / 2;
  const R = size / 2 - 16;
  const seed = hashString(`${world.name}|${world.id}|${world.type}`);
  const rng = mulberry32(seed);
  const fbmLand = makeValueNoise(seed % 100000);
  const fbmDetail = makeValueNoise((seed >>> 3) % 100000 + 7);
  const fbmCloud = makeValueNoise((seed >>> 5) % 100000 + 13);
  const o1 = rng() * 40;
  const o2 = rng() * 40;
  const o3 = rng() * 40;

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
  // Light from the upper left, toward the viewer.
  const L = [-0.52, -0.5, 0.69];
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
      const cont = fbmLand(dx * 2.3 + o1, dy * 2.3 + o2, 3);
      const det = fbmDetail(dx * 6.5 + o3, dy * 6.5, 2);
      let col;
      if (world.type === 'ember' || world.type === 'forge') {
        // Two ridged fields crossed make a branching crack NETWORK, not
        // blobs: orange-red in the thin cracks, yellow-white where the
        // network crests widest. Lava emits its own light, so the glow
        // is added after the sun shading, not multiplied by it.
        const ridge1 = 1 - Math.abs(2 * fbmLand(dx * 3.1 + o1, dy * 3.1 + o2, 3) - 1);
        const ridge2 = 1 - Math.abs(2 * fbmDetail(dx * 6.3 + o3, dy * 6.3, 2) - 1);
        const net = Math.max(ridge1, ridge2 * 0.92);
        const crack = Math.pow(clamp01((net - 0.865) / 0.135), 1.5);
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
        const tone = clamp01(band * 0.7 + cont * 0.44 + det * 0.14);
        col = mix3(surf.deep, surf.mid, surf.shallow, tone);
        img.data[i] = Math.min(255, col[0] * light);
        img.data[i + 1] = Math.min(255, col[1] * light);
        img.data[i + 2] = Math.min(255, col[2] * light);
        img.data[i + 3] = 255;
        continue;
      }
      // Land-and-sea worlds (ocean, garden).
      const land = cont > 0.52;
      if (land) {
        col = mix3(surf.landLow, surf.landHigh, surf.landHigh, clamp01((cont - 0.52) * 2.4 + det * 0.35));
      } else {
        col = mix3(surf.deep, surf.mid, surf.shallow, clamp01(cont * 1.7 + det * 0.2));
      }
      // Polar caps on the living worlds.
      if (world.type !== 'archive' && Math.abs(dy) > 0.86 && det > 0.3) {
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
        const ca = clamp01((swirl - 0.56) * 3.2) * clamp01(diff * 2.4);
        r += (238 - r) * ca * 0.75;
        g += (242 - g) * ca * 0.75;
        b += (246 - b) * ca * 0.75;
      }
      // City lights: settlements clustered on the night side of
      // inhabited worlds, like the reference's lit coastlines.
      if (surf.lights && land && diff < 0.2) {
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
      ctx.arc(px + cr * 0.3, py + cr * 0.3, cr, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(230,232,238,0.35)';
      ctx.beginPath();
      ctx.arc(px - cr * 0.25, py - cr * 0.25, cr * 0.8, 0, Math.PI * 2);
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
      // Hard shadow inside the bowl, on the anti-light side (the light
      // comes from the upper left, so shadow pools lower right).
      ctx.fillStyle = 'rgba(5,5,9,0.62)';
      ctx.beginPath();
      ctx.arc(px + cr * 0.22, py + cr * 0.22, cr * 0.82, Math.PI * -0.15, Math.PI * 0.85);
      ctx.lineTo(px, py);
      ctx.closePath();
      ctx.fill();
      // Bright rim on the lit side.
      ctx.strokeStyle = 'rgba(238,240,246,0.65)';
      ctx.lineWidth = Math.max(1.2, cr * 0.11);
      ctx.beginPath();
      ctx.arc(px, py, cr * 0.94, Math.PI * 0.95, Math.PI * 1.8);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(8,8,12,0.6)';
      ctx.beginPath();
      ctx.arc(px, py, cr * 0.94, Math.PI * 1.95, Math.PI * 2.6);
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

  // Sphere finish: a highlight toward the light, a dark limb away from
  // it, so the disc reads as a ball at any size.
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  const sheen = ctx.createRadialGradient(cx - R * 0.42, cy - R * 0.44, R * 0.08, cx, cy, R * 1.3);
  sheen.addColorStop(0, 'rgba(255,248,226,0.34)');
  sheen.addColorStop(0.4, 'rgba(255,248,226,0.05)');
  sheen.addColorStop(0.78, 'rgba(3,5,16,0.12)');
  sheen.addColorStop(1, 'rgba(2,3,12,0.6)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, size, size);
  ctx.restore();

  // Forge spires: shaded rock teeth on the silhouette.
  if (type.silhouette === 'spiked') {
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
  halo.addColorStop(0.55, type.cloud + '2e');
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
  const lang = Math.atan2(-0.5, -0.52);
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

function drawWorld(ctx, ship, world, showLabels, target, timeSec) {
  const p = projectToScreen(ship, world.x, world.y);
  if (!p.visible) return;
  const radius = PLANET_RADIUS[world.ring] * p.scale;
  if (radius < 2) return;
  const sprite = getPlanetSprite(world);
  const alpha = clamp01(0.35 + p.scale * 0.9);
  ctx.save();
  ctx.globalAlpha = world.state === 'taken' ? alpha * 0.35 : alpha;
  ctx.drawImage(sprite.main, p.x - radius, p.y - radius, radius * 2, radius * 2);
  if (sprite.front) ctx.drawImage(sprite.front, p.x - radius, p.y - radius, radius * 2, radius * 2);
  ctx.restore();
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
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = '#46e0ff';
    ctx.setLineDash([10, 8]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius + 6, 0, Math.PI * 2);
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
    const labelY = p.y - radius - (target && world === target ? 52 : 30);
    // Never print a name where the top HUD panels would strike through it.
    if (labelY < 136) return;
    ctx.save();
    ctx.font = 'bold 15px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(232,236,244,0.92)';
    ctx.fillText(world.name.toUpperCase(), p.x, labelY);
    ctx.font = '12px monospace';
    ctx.fillStyle = '#ffd98a';
    ctx.fillText(`${WORLD_TYPES[world.type].label} · ${world.ring}`, p.x, labelY + 18);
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
  const band = (width, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, width * midScale);
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i].x, points[i].y);
    ctx.stroke();
  };
  band(400, 'rgba(150,26,6,0.20)');
  band(268, 'rgba(214,52,12,0.34)');
  band(168, 'rgba(255,96,26,0.5)');
  band(88, 'rgba(255,150,50,0.62)');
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
  blobLayer(2, flameBlobs[0], 150, 0.35, 1.7);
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
    grad.addColorStop(1, `rgba(255,60,10,${0.28 * urgency})`);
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
    ctx.fillText(sector.star.toUpperCase(), p.x, p.y - r - 14);
    ctx.restore();
  }
}

function drawGate(ctx, ship, sector, timeSec, showLabels) {
  const gx = Math.cos(sector.gateAngle) * GATE_RADIUS;
  const gy = Math.sin(sector.gateAngle) * GATE_RADIUS;
  const p = projectToScreen(ship, gx, gy);
  if (!p.visible) return;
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
// LC-47 "PETA" from behind, big in the foreground: a panelled ark hull
// with solar wings, a bridge spine, three engine bells and the glowing
// archive ring around its waist. Every panel line and window is placed
// by a seeded stream, so the ship is the same ship in every frame.

const shipDetail = (() => {
  const rng = mulberry32(47047);
  const panels = [];
  for (let i = 0; i < 110; i += 1) {
    panels.push({
      x: range(rng, -228, 210), y: range(rng, -116, 66),
      w: range(rng, 14, 48), h: range(rng, 8, 22),
      tone: range(rng, -14, 16),
    });
  }
  const windows = [];
  for (let i = 0; i < 46; i += 1) {
    windows.push({ x: range(rng, -205, 205), y: range(rng, -108, 58), warm: rng() < 0.72, s: range(rng, 1.4, 2.8) });
  }
  const rivets = [];
  for (let i = 0; i < 70; i += 1) {
    rivets.push({ x: range(rng, -232, 232), y: range(rng, -118, 74) });
  }
  return { panels, windows, rivets };
})();

function drawShip(ctx, ship, harvest, timeSec) {
  const x = SHIP_SCREEN_X;
  const y = SHIP_SCREEN_Y;
  const flicker = ship.thrusting ? 0.78 + Math.random() * 0.45 : 0.3;
  ctx.save();
  ctx.translate(x, y);
  const shake = harvest.channelWorld ? Math.sin(timeSec * 31) * 1.6 : 0;
  ctx.rotate(ship.banking);
  ctx.translate(shake, 0);
  ctx.scale(1.22, 1.22);

  // Ambient engine glow behind everything.
  const glow = ctx.createRadialGradient(0, 80, 6, 0, 80, 230);
  glow.addColorStop(0, ship.thrusting ? 'rgba(120,200,255,0.5)' : 'rgba(120,200,255,0.16)');
  glow.addColorStop(1, 'rgba(120,200,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(-260, -30, 520, 320);

  // Exhaust plumes (behind the bells): a bright core inside a wide,
  // soft cone, per the reference's engine glare.
  const bells = [-150, 0, 150];
  const bellY = (bx) => (bx === 0 ? 84 : 68);
  for (const bx of bells) {
    const by = bellY(bx);
    const len = (ship.thrusting ? (bx === 0 ? 168 : 138) : 48) * flicker + 18;
    const grad = ctx.createLinearGradient(0, by, 0, by + len);
    grad.addColorStop(0, 'rgba(240,252,255,0.95)');
    grad.addColorStop(0.22, 'rgba(130,210,255,0.7)');
    grad.addColorStop(0.6, 'rgba(70,120,255,0.28)');
    grad.addColorStop(1, 'rgba(70,120,255,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(bx - 24, by);
    ctx.lineTo(bx + 24, by);
    ctx.lineTo(bx + 10, by + len);
    ctx.lineTo(bx - 10, by + len);
    ctx.closePath();
    ctx.fill();
  }

  // The bow section, beyond the ring: farther away, so narrower and
  // dimmer — the ship's length reads in its taper.
  const bowGrad = ctx.createLinearGradient(0, -240, 0, -160);
  bowGrad.addColorStop(0, '#4a5872');
  bowGrad.addColorStop(1, '#2c3750');
  ctx.fillStyle = bowGrad;
  ctx.beginPath();
  ctx.moveTo(-88, -240);
  ctx.lineTo(88, -240);
  ctx.lineTo(152, -164);
  ctx.lineTo(-152, -164);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(10,16,30,0.6)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(190,205,235,0.3)';
  ctx.lineWidth = 1.2;
  for (const by of [-218, -196]) {
    ctx.beginPath();
    ctx.moveTo(-120 + (by + 240) * 0.9, by);
    ctx.lineTo(120 - (by + 240) * 0.9, by);
    ctx.stroke();
  }
  // Bow panels and a sensor dish, so the far section is machinery too.
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-88, -240);
  ctx.lineTo(88, -240);
  ctx.lineTo(152, -164);
  ctx.lineTo(-152, -164);
  ctx.closePath();
  ctx.clip();
  const bowRng = mulberry32(9182);
  for (let i = 0; i < 22; i += 1) {
    const px = range(bowRng, -140, 120);
    const py = range(bowRng, -236, -176);
    const pw = range(bowRng, 12, 34);
    const ph = range(bowRng, 6, 14);
    ctx.fillStyle = bowRng() < 0.5 ? 'rgba(214,226,248,0.07)' : 'rgba(4,8,18,0.12)';
    ctx.fillRect(px, py, pw, ph);
    ctx.strokeStyle = 'rgba(10,16,30,0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(px, py, pw, ph);
  }
  ctx.restore();
  ctx.fillStyle = '#5a6c8f';
  ctx.beginPath();
  ctx.ellipse(-104, -232, 12, 6, 0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#8fa4c8';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-104, -226);
  ctx.lineTo(-104, -214);
  ctx.stroke();

  // Bridge tower on the bow: a squat block with a wraparound lit window
  // band, a dome and a mast — the reference's control tower.
  ctx.fillStyle = '#39496a';
  ctx.beginPath();
  ctx.moveTo(-40, -240);
  ctx.lineTo(40, -240);
  ctx.lineTo(52, -262);
  ctx.lineTo(-52, -262);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#ffd9a0';
  ctx.fillRect(-48, -258, 96, 8);
  ctx.fillStyle = 'rgba(70,20,10,0.85)';
  for (let wx = -44; wx <= 40; wx += 12) ctx.fillRect(wx, -258, 3, 8);
  ctx.fillStyle = '#2c3850';
  ctx.beginPath();
  ctx.arc(0, -262, 13, Math.PI, 0);
  ctx.fill();
  ctx.strokeStyle = '#8fa4c8';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(0, -272);
  ctx.lineTo(0, -288);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,90,74,0.95)';
  ctx.beginPath();
  ctx.arc(0, -290, 2.6, 0, Math.PI * 2);
  ctx.fill();

  // THE ARCHIVE RING: a glowing cyan section of the hull itself, wider
  // than the stern — the ship's identity, per the reference. Drawn whole
  // here; the stern hull below covers its lower band, and its near rim
  // is redrawn over the hull afterwards.
  const ringCY = -138;
  const ringRX = 248;
  const ringRY = 60;
  const drawRingBand = () => {
    ctx.save();
    // The band's lower edge, offset down: the ring has thickness, it is
    // a section of hull, not a line drawn on the sky.
    ctx.strokeStyle = '#0d2027';
    ctx.lineWidth = 21;
    ctx.beginPath();
    ctx.ellipse(0, ringCY + 10, ringRX, ringRY, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(70,224,255,0.16)';
    ctx.lineWidth = 30;
    ctx.beginPath();
    ctx.ellipse(0, ringCY, ringRX, ringRY, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#12333d';
    ctx.lineWidth = 21;
    ctx.beginPath();
    ctx.ellipse(0, ringCY, ringRX, ringRY, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(70,224,255,0.75)';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.ellipse(0, ringCY, ringRX, ringRY, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#b8f6ff';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.ellipse(0, ringCY, ringRX, ringRY, 0, 0, Math.PI * 2);
    ctx.stroke();
    // Inner structure: a second, thinner lit ellipse and radial ticks,
    // the ring's machinery showing through its own light.
    ctx.strokeStyle = 'rgba(70,224,255,0.5)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(0, ringCY, ringRX * 0.88, ringRY * 0.8, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(190,250,255,0.55)';
    ctx.lineWidth = 2;
    for (let k = 0; k < 36; k += 1) {
      const a = (k / 36) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      ctx.beginPath();
      ctx.moveTo(c * ringRX * 0.9, ringCY + s * ringRY * 0.9);
      ctx.lineTo(c * ringRX * 1.02, ringCY + s * ringRY * 1.02);
      ctx.stroke();
    }
    ctx.restore();
  };
  drawRingBand();

  // Stern hull: the great cylinder's rear, panel-banded, bells below.
  const hullPath = () => {
    ctx.beginPath();
    ctx.moveTo(-238, -96);
    ctx.quadraticCurveTo(0, -128, 238, -96);
    ctx.lineTo(246, 8);
    ctx.quadraticCurveTo(240, 58, 186, 74);
    ctx.lineTo(186, 86);
    ctx.lineTo(-186, 86);
    ctx.lineTo(-186, 74);
    ctx.quadraticCurveTo(-240, 58, -246, 8);
    ctx.closePath();
  };
  const hullGrad = ctx.createLinearGradient(0, -128, 0, 88);
  hullGrad.addColorStop(0, '#7d8db1');
  hullGrad.addColorStop(0.35, '#4c5a78');
  hullGrad.addColorStop(0.7, '#2c3750');
  hullGrad.addColorStop(1, '#171f31');
  ctx.fillStyle = hullGrad;
  hullPath();
  ctx.fill();

  // Inside the hull clip: greebles, curved wrap-around panel bands,
  // shading, rim light, windows, rivets.
  ctx.save();
  hullPath();
  ctx.clip();
  for (const p of shipDetail.panels) {
    const t = p.tone;
    ctx.fillStyle = t >= 0
      ? `rgba(214,226,248,${0.07 + t * 0.009})`
      : `rgba(4,8,18,${0.08 + (-t) * 0.01})`;
    ctx.fillRect(p.x, p.y, p.w, p.h);
    ctx.strokeStyle = 'rgba(10,16,30,0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(p.x, p.y, p.w, p.h);
  }
  // Curved bands: the cylinder's wrap lines, bowing toward the viewer.
  for (const by of [-72, -34, 4, 42]) {
    ctx.strokeStyle = 'rgba(10,16,30,0.62)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(0, by - 118, 252, 118, 0, Math.PI * 0.18, Math.PI * 0.82);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(220,232,255,0.26)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.ellipse(0, by - 115.5, 252, 118, 0, Math.PI * 0.18, Math.PI * 0.82);
    ctx.stroke();
  }
  const deck = ctx.createLinearGradient(0, -128, 0, 88);
  deck.addColorStop(0, 'rgba(255,240,210,0.14)');
  deck.addColorStop(0.45, 'rgba(255,240,210,0)');
  deck.addColorStop(1, 'rgba(2,4,10,0.4)');
  ctx.fillStyle = deck;
  ctx.fillRect(-250, -130, 500, 220);
  const rim = ctx.createLinearGradient(-250, 0, 250, 0);
  rim.addColorStop(0, 'rgba(110,170,255,0.12)');
  rim.addColorStop(0.5, 'rgba(0,0,0,0)');
  rim.addColorStop(1, 'rgba(255,140,60,0.16)');
  ctx.fillStyle = rim;
  ctx.fillRect(-250, -130, 500, 220);
  for (const wdw of shipDetail.windows) {
    ctx.fillStyle = wdw.warm ? 'rgba(255,196,110,0.85)' : 'rgba(160,220,255,0.8)';
    ctx.fillRect(wdw.x, wdw.y, wdw.s, wdw.s);
  }
  ctx.fillStyle = 'rgba(8,12,24,0.5)';
  for (const rv of shipDetail.rivets) ctx.fillRect(rv.x, rv.y, 2, 2);
  ctx.restore();

  hullPath();
  ctx.strokeStyle = '#0a0f1e';
  ctx.lineWidth = 3;
  ctx.stroke();
  // Gold trim line along the stern's lower deck.
  ctx.strokeStyle = 'rgba(224,178,84,0.7)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-186, 84);
  ctx.lineTo(186, 84);
  ctx.stroke();

  // The ring's near rim over the stern's top edge: the glow continues
  // across the hull, so ring and hull read as one machine.
  ctx.save();
  ctx.beginPath();
  ctx.rect(-260, ringCY, 520, ringRY + 26);
  ctx.clip();
  ctx.strokeStyle = 'rgba(70,224,255,0.28)';
  ctx.lineWidth = 15;
  ctx.beginPath();
  ctx.ellipse(0, ringCY, ringRX, ringRY, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#46e0ff';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.ellipse(0, ringCY, ringRX, ringRY, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#c8f8ff';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.ellipse(0, ringCY, ringRX, ringRY, 0, 0, Math.PI * 2);
  ctx.stroke();
  // Gold record nodes riding the near rim.
  ctx.fillStyle = '#ffd65a';
  for (let k = 0; k < 7; k += 1) {
    const a = (k / 6) * Math.PI;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * ringRX, ringCY + Math.sin(a) * ringRY, 3.6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Sensor dishes on the stern deck (from the three-quarter reference).
  for (const sx of [-196, 196]) {
    ctx.strokeStyle = '#8fa4c8';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(sx, -96);
    ctx.lineTo(sx, -112);
    ctx.stroke();
    ctx.fillStyle = '#5a6c8f';
    ctx.beginPath();
    ctx.ellipse(sx, -116, 13, 6.5, sx < 0 ? 0.5 : -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(200,215,245,0.5)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  // Small finlets at the stern's flanks.
  for (const side of [-1, 1]) {
    ctx.fillStyle = '#232f49';
    ctx.beginPath();
    ctx.moveTo(side * 240, -6);
    ctx.lineTo(side * 272, 16);
    ctx.lineTo(side * 242, 30);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = side < 0 ? '#ff5a4a' : '#46ff9a';
    ctx.beginPath();
    ctx.arc(side * 268, 15, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Engine bells: three great nozzles with metallic rims, an orange
  // accent ring, and throats that blaze white-blue.
  for (const bx of bells) {
    const by = bellY(bx);
    const w = bx === 0 ? 40 : 36;
    ctx.fillStyle = '#0a0e1a';
    ctx.beginPath();
    ctx.moveTo(bx - w * 0.66, by - 26);
    ctx.lineTo(bx + w * 0.66, by - 26);
    ctx.lineTo(bx + w, by + 4);
    ctx.lineTo(bx - w, by + 4);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(190,205,235,0.65)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,130,50,0.8)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(bx - w * 0.94, by - 2);
    ctx.lineTo(bx + w * 0.94, by - 2);
    ctx.stroke();
    const throat = ctx.createRadialGradient(bx, by, 1, bx, by, w * 0.85);
    throat.addColorStop(0, '#ffffff');
    throat.addColorStop(0.4, '#c4ecff');
    throat.addColorStop(0.75, 'rgba(96,170,255,0.55)');
    throat.addColorStop(1, 'rgba(70,150,255,0.05)');
    ctx.fillStyle = throat;
    ctx.beginPath();
    ctx.ellipse(bx, by, w * 0.85, 10, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Harvest emitter, raised on the tower while the beam works.
  if (harvest.channelWorld) {
    ctx.strokeStyle = '#ffd65a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, -288);
    ctx.lineTo(0, -308);
    ctx.stroke();
    ctx.fillStyle = '#ffd65a';
    ctx.beginPath();
    ctx.arc(0, -310, 6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}


// --- Beams ------------------------------------------------------------------

function drawBeams(ctx, ship, harvest, timeSec) {
  const target = harvest.target;
  if (target && target.state !== 'lit' && target.state !== 'taken') {
    const p = projectToScreen(ship, target.x, target.y);
    if (p.visible) {
      // Scan ring: cyan circles expanding from the ship toward the world.
      const pulse = (timeSec * 0.9) % 1;
      ctx.save();
      ctx.strokeStyle = `rgba(70,224,255,${0.9 - pulse * 0.6})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(SHIP_SCREEN_X, SHIP_SCREEN_Y, 40 + pulse * 260, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(70,224,255,0.5)';
      ctx.setLineDash([8, 8]);
      ctx.beginPath();
      ctx.moveTo(SHIP_SCREEN_X, SHIP_SCREEN_Y);
      ctx.lineTo(p.x, p.y);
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
      const pr = PLANET_RADIUS[world.ring] * p.scale;
      const tx = p.x - pr * 0.42;
      const ty = p.y - pr * 0.55;
      const wobble = Math.sin(timeSec * 17) * 3;
      ctx.save();
      ctx.strokeStyle = 'rgba(255,214,90,0.32)';
      ctx.lineWidth = 16;
      ctx.beginPath();
      ctx.moveTo(SHIP_SCREEN_X + wobble, SHIP_SCREEN_Y - 60);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      ctx.strokeStyle = '#ffd65a';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(SHIP_SCREEN_X + wobble, SHIP_SCREEN_Y - 60);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      // Pay rides the beam home: gold motes climbing from planet to ship.
      for (let k = 0; k < 5; k += 1) {
        const t = ((timeSec * 0.7 + k / 5) % 1);
        const mx = tx + (SHIP_SCREEN_X - tx) * t;
        const my = ty + (SHIP_SCREEN_Y - 60 - ty) * t;
        ctx.fillStyle = `rgba(255,214,90,${0.9 - t * 0.5})`;
        ctx.beginPath();
        ctx.arc(mx, my, 4 - t * 2, 0, Math.PI * 2);
        ctx.fill();
      }
      // Channel progress ring on the world.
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
  drawDebris(ctx, ship, dt);
  if (playScreen) drawBeams(ctx, ship, harvest, timeSec);
  drawShip(ctx, ship, harvest, timeSec);

  // Vignette: the frame closes in at the edges, never flat.
  const vig = ctx.createRadialGradient(640, 360, 320, 640, 360, 780);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(2,4,12,0.5)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
}
