// Rendering for LAST CARTOGRAPHER: one chase-camera projection for every
// world object, planets pre-painted to sprites, the supernova wall as a
// burning band, and the ship drawn big in the foreground. Far things are
// small and dim, near things are big and detailed — one rule, no exceptions.
import { VIEW_W, VIEW_H, FOV, SHIP_SCREEN_X, SHIP_SCREEN_Y, HORIZON_Y, DEPTH_SQUEEZE, GATE_RADIUS } from './config.js';
import { mulberry32, makeValueNoise, range } from './random.js';
import { WORLD_TYPES } from './worlds.js';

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

// --- Nebula and stars ---------------------------------------------------

const nebulaCanvas = document.createElement('canvas');
nebulaCanvas.width = 320;
nebulaCanvas.height = 180;
let nebulaAge = 0;
let nebulaReady = false;

function paintNebulaInto(buffer, seed, timeSec) {
  const ctx = buffer.getContext('2d');
  const fbm = makeValueNoise(seed);
  const img = ctx.createImageData(buffer.width, buffer.height);
  const drift = timeSec * 0.008;
  for (let y = 0; y < buffer.height; y += 1) {
    for (let x = 0; x < buffer.width; x += 1) {
      const n = fbm(x / 52 + drift, y / 52, 3);
      const m = fbm(x / 23 - drift * 1.7 + 40, y / 23 + 11, 2);
      const i = (y * buffer.width + x) * 4;
      // Indigo-violet clouds with ember veins where the noise peaks.
      const ember = Math.max(0, m - 0.58) * 3.4;
      const violet = Math.max(0, n - 0.55) * 1.6;
      img.data[i] = Math.min(255, 20 + n * 58 + ember * 215);
      img.data[i + 1] = Math.min(255, 24 + n * 46 + ember * 105 + violet * 20);
      img.data[i + 2] = Math.min(255, 62 + n * 100 + ember * 28 + violet * 60);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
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
    // Rocks drift with the ship: wrap them in a box that follows it.
    let rx = rock.x;
    let ry = rock.y;
    let dx = rx - ship.x;
    let dy = ry - ship.y;
    if (dx > 2600) rock.x -= 5200;
    if (dx < -2600) rock.x += 5200;
    if (dy > 2600) rock.y -= 5200;
    if (dy < -2600) rock.y += 5200;
    dx = rock.x - ship.x;
    dy = rock.y - ship.y;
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

const planetSprites = new Map();

function paintPlanetSprite(typeKey, variant) {
  const type = WORLD_TYPES[typeKey];
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  const R = size / 2 - 14;
  const rng = mulberry32(7000 + variant * 977 + typeKey.length * 131);
  const fbm = makeValueNoise(3000 + variant * 57 + typeKey.length);

  // Ring behind the disc for ringed worlds.
  if (type.silhouette === 'ringed') {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.42);
    ctx.strokeStyle = 'rgba(214,178,94,0.85)';
    ctx.lineWidth = 16;
    ctx.beginPath();
    ctx.ellipse(0, 0, R * 1.55, R * 0.34, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(244,212,124,0.5)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(0, 0, R * 1.42, R * 0.28, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // The disc: base colour, noise terrain, type silhouette.
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (x - cx) / R;
      const dy = (y - cy) / R;
      const d = Math.hypot(dx, dy);
      if (d > 1) continue;
      const n = fbm(x / 90 + variant * 3, y / 90, 3);
      const m = fbm(x / 34 + 9, y / 34 + 4, 2);
      const i = (y * size + x) * 4;
      let r;
      let g;
      let b;
      if (typeKey === 'ocean') {
        const swirl = Math.sin((x * 0.05 + y * 0.02) + n * 6) * 0.5 + 0.5;
        r = 24 + n * 30 + swirl * 20;
        g = 110 + n * 60 + swirl * 30;
        b = 190 + n * 40;
        if (m > 0.62) { r = 225; g = 238; b = 245; }
      } else if (typeKey === 'garden') {
        const land = n > 0.52;
        r = land ? 120 + m * 90 : 30 + n * 30;
        g = land ? 190 + m * 40 : 120 + n * 50;
        b = land ? 70 + m * 30 : 110 + n * 40;
        if (m > 0.68) { r = 232; g = 247; b = 208; }
      } else if (typeKey === 'ember') {
        const crack = Math.abs(Math.sin((x + y) * 0.09 + n * 9));
        r = 150 + n * 80 + (crack < 0.12 ? 105 : 0);
        g = 40 + n * 40 + (crack < 0.12 ? 90 : 0);
        b = 16 + n * 20;
      } else if (typeKey === 'tomb') {
        const crater = Math.sin(x * 0.21) * Math.sin(y * 0.19) + n;
        r = 110 + n * 60 - (crater > 1.15 ? 45 : 0);
        g = 115 + n * 60 - (crater > 1.15 ? 45 : 0);
        b = 125 + n * 60 - (crater > 1.15 ? 45 : 0);
      } else if (typeKey === 'forge') {
        const fissure = Math.abs(Math.sin((x - y) * 0.11 + m * 8));
        r = 130 + n * 70 + (fissure < 0.1 ? 120 : 0);
        g = 22 + n * 30 + (fissure < 0.1 ? 60 : 0);
        b = 20 + n * 16;
      } else { // archive
        const t = (n * 6 + m * 4) % 1;
        r = 196 + t * 36;
        g = 158 + t * 32;
        b = 82 + t * 22;
      }
      // Terminator: the side away from the star falls into shadow.
      const shade = 1 - 0.55 * Math.max(0, (dx + dy) * 0.7);
      img.data[i] = Math.min(255, r * shade);
      img.data[i + 1] = Math.min(255, g * shade);
      img.data[i + 2] = Math.min(255, b * shade);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Cut the disc out of the square, then re-shade the rim.
  ctx.save();
  ctx.globalCompositeOperation = 'destination-in';
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Sphere shading: lit from the upper left, falling dark toward the lower
  // right limb, so the disc reads as a ball and never as a flat coin.
  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';
  const light = ctx.createRadialGradient(cx - R * 0.45, cy - R * 0.5, R * 0.1, cx, cy, R * 1.25);
  light.addColorStop(0, 'rgba(255,246,220,0.5)');
  light.addColorStop(0.45, 'rgba(255,246,220,0.08)');
  light.addColorStop(0.75, 'rgba(4,6,18,0.15)');
  light.addColorStop(1, 'rgba(2,4,14,0.65)');
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, size, size);
  ctx.restore();

  // Silhouette extras: spikes for forge, crater rims for tomb.
  if (type.silhouette === 'spiked') {
    ctx.fillStyle = '#1d0505';
    for (let k = 0; k < 14; k += 1) {
      const a = (k / 14) * Math.PI * 2 + rng() * 0.2;
      const h = R * (0.12 + rng() * 0.16);
      const bx = cx + Math.cos(a) * R * 0.96;
      const by = cy + Math.sin(a) * R * 0.96;
      const tx = cx + Math.cos(a) * (R + h);
      const ty = cy + Math.sin(a) * (R + h);
      const px = cx + Math.cos(a + 0.09) * R * 0.96;
      const py = cy + Math.sin(a + 0.09) * R * 0.96;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(tx, ty);
      ctx.lineTo(px, py);
      ctx.closePath();
      ctx.fill();
    }
  }
  if (type.silhouette === 'cratered') {
    ctx.strokeStyle = 'rgba(40,42,48,0.8)';
    ctx.lineWidth = 3;
    for (let k = 0; k < 9; k += 1) {
      const a = rng() * Math.PI * 2;
      const rr = rng() * R * 0.7;
      const cr = R * (0.05 + rng() * 0.09);
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, cr, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // Atmosphere rim.
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R - 1, 0, Math.PI * 2);
  ctx.strokeStyle = type.cloud;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.restore();
  return canvas;
}

export function getPlanetSprite(typeKey, variant) {
  const key = `${typeKey}-${variant}`;
  let sprite = planetSprites.get(key);
  if (!sprite) {
    sprite = paintPlanetSprite(typeKey, variant);
    planetSprites.set(key, sprite);
  }
  return sprite;
}

function drawWorld(ctx, ship, world, showLabels) {
  const p = projectToScreen(ship, world.x, world.y);
  if (!p.visible) return;
  const radius = PLANET_RADIUS[world.ring] * p.scale;
  if (radius < 2) return;
  const sprite = getPlanetSprite(world.type, world.variant);
  const alpha = clamp01(0.35 + p.scale * 0.9);
  ctx.save();
  ctx.globalAlpha = world.state === 'taken' ? alpha * 0.35 : alpha;
  ctx.drawImage(sprite, p.x - radius, p.y - radius, radius * 2, radius * 2);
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
  // Name label for worlds close enough to read — play screen only, so the
  // title and end screens keep their own text clean.
  if (showLabels && p.scale > 0.45 && radius > 26) {
    ctx.save();
    ctx.font = 'bold 15px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(232,236,244,0.92)';
    ctx.fillText(world.name.toUpperCase(), p.x, p.y - radius - 30);
    ctx.font = '12px monospace';
    ctx.fillStyle = '#ffd98a';
    ctx.fillText(`${WORLD_TYPES[world.type].label} · ${world.ring}`, p.x, p.y - radius - 12);
    ctx.restore();
  }
}

// --- The supernova wall ---------------------------------------------------

function drawSupernovaWall(ctx, ship, wall, timeSec) {
  const shipR = Math.hypot(ship.x, ship.y);
  const countdown = Math.max(0, (shipR - wall.radius) / wall.speed);
  // Sample the wall circle densely on the arc facing the ship.
  const baseAngle = Math.atan2(ship.y, ship.x);
  const points = [];
  for (let a = baseAngle - 1.5; a <= baseAngle + 1.5; a += 0.012) {
    const x = Math.cos(a) * wall.radius;
    const y = Math.sin(a) * wall.radius;
    const p = projectToScreen(ship, x, y);
    if (p.visible) points.push(p);
  }
  if (points.length < 2) return;
  const midScale = points[Math.floor(points.length / 2)].scale;
  // The burning band first: one continuous stroke through the arc, so the
  // wall reads as a wall of fire and never as beads on a string.
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const band = (width, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, width * midScale);
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i].x, points[i].y);
    ctx.stroke();
  };
  band(340, 'rgba(255,60,10,0.14)');
  band(180, 'rgba(255,110,30,0.4)');
  band(80, 'rgba(255,150,50,0.6)');
  // Flame blobs riding the band, so the edge boils.
  for (let pass = 0; pass < 2; pass += 1) {
    const width = pass === 0 ? 130 : 56;
    const color = pass === 0 ? 'rgba(255,122,38,0.5)' : 'rgba(255,205,110,0.9)';
    ctx.fillStyle = color;
    for (let i = 0; i < points.length; i += 1) {
      const p = points[i];
      const wobble = Math.sin(timeSec * 2.4 + p.x * 0.02 + pass * 2) * 7;
      const r = Math.max(2, width * p.scale * 0.8 + wobble);
      ctx.beginPath();
      ctx.arc(p.x, p.y + wobble * 0.4, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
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
  // A soft green glow so the gate reads from across the sector.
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

function drawShip(ctx, ship, harvest, timeSec) {
  const x = SHIP_SCREEN_X;
  const y = SHIP_SCREEN_Y;
  const flicker = ship.thrusting ? 0.75 + Math.random() * 0.5 : 0.25;
  ctx.save();
  ctx.translate(x, y);
  // Banking rolls the whole hull; harvest shake is small and meaningful.
  const shake = harvest.channelWorld ? Math.sin(timeSec * 31) * 1.6 : 0;
  ctx.rotate(ship.banking);
  ctx.translate(shake, 0);
  // The ark reads big in the foreground: everything below is drawn 1.3x.
  ctx.scale(1.3, 1.3);

  // Engine glow behind the hull.
  const glow = ctx.createRadialGradient(0, 44, 4, 0, 44, 90);
  glow.addColorStop(0, ship.thrusting ? 'rgba(120,200,255,0.55)' : 'rgba(120,200,255,0.18)');
  glow.addColorStop(1, 'rgba(120,200,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(-110, -20, 220, 160);

  // Engine flames first (behind the hull).
  const flames = [-86, 0, 86];
  for (const fx of flames) {
    const len = (ship.thrusting ? 66 : 26) * flicker + 14;
    const grad = ctx.createLinearGradient(0, 34, 0, 34 + len);
    grad.addColorStop(0, '#dff4ff');
    grad.addColorStop(0.4, '#46c8ff');
    grad.addColorStop(1, 'rgba(70,120,255,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(fx - 13, 30);
    ctx.lineTo(fx + 13, 30);
    ctx.lineTo(fx, 34 + len);
    ctx.closePath();
    ctx.fill();
  }

  // Hull: a wide seed-shaped ark, steel with a lit top edge and gold trim.
  const hull = ctx.createLinearGradient(0, -78, 0, 48);
  hull.addColorStop(0, '#5a6a8c');
  hull.addColorStop(0.35, '#3d4a63');
  hull.addColorStop(0.7, '#232c3d');
  hull.addColorStop(1, '#141a28');
  ctx.fillStyle = hull;
  ctx.beginPath();
  ctx.moveTo(0, -78);
  ctx.bezierCurveTo(52, -66, 118, -34, 138, 6);
  ctx.bezierCurveTo(146, 22, 132, 40, 108, 44);
  ctx.lineTo(58, 48);
  ctx.lineTo(-58, 48);
  ctx.lineTo(-108, 44);
  ctx.bezierCurveTo(-132, 40, -146, 22, -138, 6);
  ctx.bezierCurveTo(-118, -34, -52, -66, 0, -78);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#c9962e';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Top highlight: a lit spine along the hull's crown.
  ctx.strokeStyle = 'rgba(220,232,255,0.5)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-58, -58);
  ctx.quadraticCurveTo(0, -80, 58, -58);
  ctx.stroke();

  // Bridge tower on the crown.
  ctx.fillStyle = '#2c3850';
  ctx.beginPath();
  ctx.moveTo(-26, -64);
  ctx.lineTo(26, -64);
  ctx.lineTo(18, -82);
  ctx.lineTo(-18, -82);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(200,215,245,0.6)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#9fd0ff';
  ctx.fillRect(-14, -78, 28, 5);

  // Side pods: the ark's flanks carry their own tanks.
  for (const side of [-1, 1]) {
    ctx.fillStyle = '#2e3a52';
    ctx.beginPath();
    ctx.ellipse(side * 112, 8, 26, 15, side * 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(160,175,205,0.4)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // Panel seams.
  ctx.strokeStyle = 'rgba(190,205,235,0.45)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-96, -8);
  ctx.lineTo(96, -8);
  ctx.moveTo(-70, 22);
  ctx.lineTo(70, 22);
  ctx.moveTo(0, -78);
  ctx.lineTo(0, 48);
  ctx.stroke();

  // The archive ring: a glowing band around the mid-hull, where the 47
  // worlds are recorded.
  ctx.save();
  ctx.strokeStyle = '#46e0ff';
  ctx.globalAlpha = 0.9;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.ellipse(0, -6, 118, 20, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(70,224,255,0.35)';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.ellipse(0, -6, 118, 20, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Engine nozzles: three bright cores.
  for (const fx of flames) {
    ctx.fillStyle = '#0b1020';
    ctx.beginPath();
    ctx.arc(fx, 34, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#bfe9ff';
    ctx.beginPath();
    ctx.arc(fx, 34, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(fx, 34, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Harvest arm, raised while the beam works.
  if (harvest.channelWorld) {
    ctx.strokeStyle = '#ffd65a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, -70);
    ctx.lineTo(0, -96);
    ctx.stroke();
    ctx.fillStyle = '#ffd65a';
    ctx.beginPath();
    ctx.arc(0, -98, 6, 0, Math.PI * 2);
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
  // Sky: one low-res nebula buffer stretched over the whole frame — soft
  // clouds, never a tiled grid — drifting slowly with the ship.
  nebulaAge += dt;
  if (!nebulaReady || nebulaAge > 0.5) {
    paintNebulaInto(nebulaCanvas, game.seed, timeSec);
    nebulaReady = true;
    nebulaAge = 0;
  }
  const driftX = (ship.x * 0.015) % 60;
  const driftY = (ship.y * 0.015) % 60;
  ctx.drawImage(nebulaCanvas, -60 + driftX, -60 + driftY, VIEW_W + 120, VIEW_H + 120);
  // Deep-space base so the nebula never washes out.
  ctx.fillStyle = 'rgba(6,8,24,0.28)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  drawStarfield(ctx, ship, timeSec);
  // Scene text (world names, star, gate, beam, floating pay) belongs to
  // the play screen only; the title and end screens draw their own words
  // over a clean backdrop.
  const playScreen = game.screen === 'play' || game.screen === 'paused';
  drawStar(ctx, ship, sector, playScreen);
  drawGate(ctx, ship, sector, timeSec, playScreen);
  drawSupernovaWall(ctx, ship, wall, timeSec);
  // Worlds far to near so the close ones overlap the far ones.
  const sorted = sector.worlds.slice().sort((a, b) => {
    const da = Math.hypot(a.x - ship.x, a.y - ship.y);
    const db = Math.hypot(b.x - ship.x, b.y - ship.y);
    return db - da;
  });
  for (const world of sorted) drawWorld(ctx, ship, world, playScreen);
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
