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
import { createShipArt } from './ship-art.js';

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
      // Colour grade (environment Step 5): the voids sink darker
      // so the lit structure stands off them, cloud and wisp
      // colours run more saturated, and a warm amber field — the
      // same warp field read the other way — gilds some regions
      // like distant star-forming dust, so the still sky carries
      // two hues instead of one.
      const warm = clamp01((warp - 0.56) * 2.4) * cloud;
      let rr = 4 + cloud * 30 + wisp * 56 + warm * 46;
      let gg = 5 + cloud * 15 + wisp * 24 + warm * 22;
      let bb = 13 + cloud * 84 + wisp * 88 + warm * 6;
      const violet = clamp01((n1 - 0.54) * 1.9);
      rr += violet * 38;
      bb += violet * 26;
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
      // Kept thin: structure over the far layer, never a second sky
      // that fills the frame. (Strength lifted in the Step 5 grade.)
      img.data[i] = 66 + hueMix * 104;
      img.data[i + 1] = 54 + hueMix * 34;
      img.data[i + 2] = 158 - hueMix * 22;
      img.data[i + 3] = Math.min(150, fil * 160);
    }
  }
  ctx.putImageData(img, 0, 0);
  // A few soft knots where filaments gather. A knot crossing the
  // panorama's wrap edge is painted again on the other side, so the
  // tiled sky has no seam.
  const rng = mulberry32(seed ^ 0x9e37);
  for (let k = 0; k < 14; k += 1) {
    const kx = rng() * PANO_W;
    const ky = PANO_H * (0.25 + rng() * 0.5);
    const kr = 30 + rng() * 80;
    for (const ox of [0, -PANO_W, PANO_W]) {
      if (ox !== 0 && kx + ox - kr > 0 && kx + ox + kr < PANO_W) continue;
      const grad = ctx.createRadialGradient(kx + ox, ky, 0, kx + ox, ky, kr);
      // Every third knot runs warm (Step 5 grade): the filament
      // field gains a second hue at its gathering points.
      grad.addColorStop(0, k % 3 === 2 ? 'rgba(255,178,110,0.11)' : 'rgba(168,150,255,0.16)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(kx + ox - kr, ky - kr, kr * 2, kr * 2);
    }
  }
  return c;
}

function paintNebulaGlow(seed) {
  // The breathing colour wash (environment Step 5): a transparent
  // panorama of large, soft colour fields — violet and warm amber
  // — baked once per sector and drawn over the structure layers
  // at a slowly breathing strength. The colour is in every still;
  // the breathing only varies how much. Wrap-safe like the knots.
  const c = document.createElement('canvas');
  c.width = PANO_W;
  c.height = PANO_H;
  const ctx = c.getContext('2d');
  const rng = mulberry32(seed ^ 0x77c3);
  for (let k = 0; k < 12; k += 1) {
    const kx = rng() * PANO_W;
    const ky = PANO_H * (0.15 + rng() * 0.7);
    const kr = 180 + rng() * 240;
    const warm = k % 3 === 1;
    const a = 0.10 + rng() * 0.06;
    for (const ox of [0, -PANO_W, PANO_W]) {
      if (ox !== 0 && kx + ox - kr > 0 && kx + ox + kr < PANO_W) continue;
      const grad = ctx.createRadialGradient(kx + ox, ky, 0, kx + ox, ky, kr);
      grad.addColorStop(0, warm ? `rgba(255,170,100,${a * 0.85})` : `rgba(150,120,255,${a})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(kx + ox - kr, ky - kr, kr * 2, kr * 2);
    }
  }
  return c;
}

const nebulaCache = new Map();

function sectorNebula(game) {
  const key = `${game.sectorIndex ?? 0}|${game.sector.star}`;
  let entry = nebulaCache.get(key);
  if (!entry) {
    const seed = hashString(`neb|${key}`);
    entry = {
      far: paintFarPanorama(seed),
      mid: paintMidPanorama(seed ^ 0x51ab),
      glow: paintNebulaGlow(seed),
      phase: (seed % 628) / 100,
    };
    nebulaCache.set(key, entry);
    if (nebulaCache.size > 3) nebulaCache.delete(nebulaCache.keys().next().value);
  }
  return entry;
}

function drawPanoLayer(ctx, canvas, off, yOff) {
  // Segments are capped at the viewport width: the panorama is
  // drawn 1:1 horizontally, so anything past VIEW_W is clipped by
  // the canvas anyway — don't rasterize it.
  const w1 = Math.min(PANO_W - off, VIEW_W);
  ctx.drawImage(canvas, off, 0, w1, PANO_H, 0, yOff, w1, VIEW_H + 100);
  if (off > 0 && PANO_W - off < VIEW_W) {
    const w2 = Math.min(off, VIEW_W - (PANO_W - off));
    if (w2 > 0) ctx.drawImage(canvas, 0, 0, w2, PANO_H, PANO_W - off, yOff, w2, VIEW_H + 100);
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

function drawNebula(ctx, game, timeSec) {
  const { ship, dive, wall } = game;
  const layers = sectorNebula(game);
  const yOff = -50 + Math.min(30, Math.hypot(ship.x, ship.y) * 0.004);
  drawPanoLayer(ctx, layers.far, nebulaLayerScroll('far', ship), yOff);
  drawPanoLayer(ctx, layers.mid, nebulaLayerScroll('mid', ship), yOff);
  // The breathing colour wash rides the mid layer's scroll, so it
  // never swims against the structure it tints.
  const breath = 0.62 + 0.38 * (0.5 + 0.5 * Math.sin(timeSec * 0.35 + layers.phase));
  ctx.save();
  ctx.globalAlpha = breath;
  drawPanoLayer(ctx, layers.glow, nebulaLayerScroll('mid', ship), yOff);
  ctx.restore();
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
// The star field wraps on a 2400 x 1600 field. The two far layers
// are baked ONCE into tiles of that field and drawn per frame by
// offset alone under the field's rotation — no star is ever plotted
// again. They are baked at the mean of their twinkle range; the
// near layer (26 bright stars) stays as points precisely so its
// twinkle and cross sparkles stay alive — 26 points is the whole
// cost. Tile placement reproduces the point math exactly: a star at
// tile (x, y) lands where the old formula put it, modulo the field.
const STAR_FIELD_W = 2400;
const STAR_FIELD_H = 1600;

function paintStarTile(layer, stars) {
  const c = document.createElement('canvas');
  c.width = STAR_FIELD_W;
  c.height = STAR_FIELD_H;
  const g = c.getContext('2d');
  g.fillStyle = '#dfe9ff';
  for (const star of stars) {
    const a = layer.bright * 0.825;
    g.globalAlpha = a;
    g.fillRect(star.x, star.y, layer.size, layer.size);
    if (star.cross) {
      g.globalAlpha = a * 0.8;
      g.fillRect(star.x - 4, star.y - 0.5, 8, 1);
      g.fillRect(star.x - 0.5, star.y - 4, 1, 8);
    }
  }
  g.globalAlpha = 1;
  return c;
}

const starFields = STAR_LAYERS.map((layer, li) => {
  const rng = mulberry32(9000 + li * 131);
  const stars = [];
  for (let i = 0; i < layer.count; i += 1) {
    stars.push({ x: rng() * STAR_FIELD_W, y: rng() * STAR_FIELD_H, phase: rng() * Math.PI * 2, cross: rng() < 0.14 });
  }
  return { layer, stars, tile: li < 2 ? paintStarTile(layer, stars) : null };
});

function drawStarfield(ctx, ship, timeSec) {
  const rot = Math.PI / 2 - ship.angle;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  for (const field of starFields) {
    const { layer, stars, tile } = field;
    if (tile) {
      const offX = (((ship.x * layer.par) % STAR_FIELD_W) + STAR_FIELD_W) % STAR_FIELD_W;
      const offY = (((ship.y * layer.par) % STAR_FIELD_H) + STAR_FIELD_H) % STAR_FIELD_H;
      ctx.save();
      ctx.translate(VIEW_W / 2, VIEW_H / 2);
      ctx.scale(1, 0.8);
      ctx.rotate(rot);
      const bx = -offX - STAR_FIELD_W / 2;
      const by = -offY - STAR_FIELD_H / 2;
      for (const dx of [0, STAR_FIELD_W]) {
        for (const dy of [0, STAR_FIELD_H]) {
          // Skip tile copies whose rotated bounds miss the viewport
          // entirely — only the copies that can contribute pixels
          // are drawn.
          const ox = bx + dx;
          const oy = by + dy;
          let mnx = 1e9, mny = 1e9, mxx = -1e9, mxy = -1e9;
          for (const [cx, cy] of [[ox, oy], [ox + STAR_FIELD_W, oy], [ox, oy + STAR_FIELD_H], [ox + STAR_FIELD_W, oy + STAR_FIELD_H]]) {
            const px = VIEW_W / 2 + (cx * cos - cy * sin);
            const py = VIEW_H / 2 + (cx * sin + cy * cos) * 0.8;
            if (px < mnx) mnx = px;
            if (px > mxx) mxx = px;
            if (py < mny) mny = py;
            if (py > mxy) mxy = py;
          }
          if (mxx < 0 || mnx > VIEW_W || mxy < 0 || mny > VIEW_H) continue;
          ctx.drawImage(tile, ox, oy);
        }
      }
      ctx.restore();
      continue;
    }
    for (const star of stars) {
      let lx = star.x - ship.x * layer.par;
      let ly = star.y - ship.y * layer.par;
      lx = ((lx % STAR_FIELD_W) + STAR_FIELD_W) % STAR_FIELD_W - STAR_FIELD_W / 2;
      ly = ((ly % STAR_FIELD_H) + STAR_FIELD_H) % STAR_FIELD_H - STAR_FIELD_H / 2;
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

// Catch-light sprites (environment Step 6): two baked radial
// flashes — pale starlight, warm firelight — shared by every
// tumbling fragment.
function paintGlintSprite(rgb) {
  const c = document.createElement('canvas');
  c.width = 48;
  c.height = 48;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(24, 24, 1, 24, 24, 23);
  grad.addColorStop(0, `rgba(${rgb},0.85)`);
  grad.addColorStop(0.4, `rgba(${rgb},0.28)`);
  grad.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 48, 48);
  return c;
}
const glintCool = paintGlintSprite('216,230,255');
const glintWarm = paintGlintSprite('255,186,102');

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
  const wallR = game ? game.wall.radius : Infinity;
  for (const rock of debris) {
    const wrap = rock.wrap || 2600;
    if (rock.x - ship.x > wrap) rock.x -= wrap * 2;
    if (rock.x - ship.x < -wrap) rock.x += wrap * 2;
    if (rock.y - ship.y > wrap) rock.y -= wrap * 2;
    if (rock.y - ship.y < -wrap) rock.y += wrap * 2;
    // Slow drift (environment Step 6): every fragment creeps on a
    // seeded velocity derived from its own seed — the shared field
    // stream is untouched, the wrap keeps the drift bounded, and
    // the motion is dt-based like the tumble, so it freezes on
    // pause with everything else.
    if (rock.dvx === undefined) {
      const drng = mulberry32(rock.seed ^ 0xd21f);
      rock.dvx = range(drng, -5, 5);
      rock.dvy = range(drng, -5, 5);
    }
    rock.x += rock.dvx * dt;
    rock.y += rock.dvy * dt;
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
    // Catch-light (environment Step 6): as a fragment tumbles, its
    // lit face sweeps past the light and flashes briefly — a sharp
    // function of the tumble angle and the item's seed. Fragments
    // near the firefront flash warm and stronger; the rest flash
    // pale starlight. Additive, capped, and small: a glint, never
    // a glow that could hide the ship or a marker.
    if (rock.cls !== 'dust') {
      const sweep = 0.5 + 0.5 * Math.cos(rock.rot - (rock.seed % 628) / 100);
      const glint = Math.pow(sweep, 6);
      if (glint > 0.45) {
        const prox = wallR === Infinity ? 0 : clamp01(1 - Math.abs(Math.hypot(rock.x, rock.y) - wallR) / 600);
        const gr = r * (1.6 + 1.8 * glint);
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = glint * (0.10 + 0.26 * prox);
        ctx.drawImage(prox > 0.35 ? glintWarm : glintCool, -gr, -gr, gr * 2, gr * 2);
        ctx.globalCompositeOperation = 'source-over';
      }
    }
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
    // Each band is drawn as short arc segments whose alpha varies
    // by a deterministic grain, so the ring reads as countless small
    // bodies with gaps — not a set of perfect hoops.
    let bandIdx = 0;
    for (const band of ringBands) {
      const warm = band.tone > 0.6;
      c2.lineWidth = band.w;
      const SEG = 28;
      for (let s = 0; s < SEG; s += 1) {
        const g = sparkle(bandIdx * 31 + 7, s * 17 + 3, 5);
        let a = band.a * (0.68 + g * 0.32);
        if (g < 0.1) a *= 0.22;
        c2.strokeStyle = warm
          ? `rgba(238,200,116,${a})`
          : `rgba(168,128,62,${a})`;
        c2.beginPath();
        c2.ellipse(0, 0, R * band.r, R * band.r * 0.3, 0, (s / SEG) * Math.PI * 2, ((s + 1) / SEG) * Math.PI * 2);
        c2.stroke();
      }
      bandIdx += 1;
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
        const heatRaw = fbmCloud(dx * 1.7 + o2, dy * 1.7, 2);
        const hot = 0.35 + heatRaw * 1.05;
        const crack = Math.pow(clamp01((net - 0.85) / 0.15), 1.5) * hot;
        const core = Math.pow(clamp01((net - 0.94) / 0.06), 2);
        col = mix3(surf.deep, surf.mid, surf.shallow, clamp01(cont * 1.1 + det * 0.25));
        // Cooling plates: darker patches between the cracks, with a
        // rough basalt speckle so the plate reads as rock, not paper.
        const plate = fbmDetail(dx * 4 + o2, dy * 4, 2);
        if (plate > 0.62) {
          const rough = 0.5 + det * 0.28;
          col[0] *= rough; col[1] *= rough; col[2] *= rough * 1.05;
        }
        // Lava pools: where the heat field crests and the crack
        // network leaves a basin, molten rock gathers and glows as a
        // filled pool, not a line.
        const pool = clamp01((heatRaw - 0.74) / 0.1) * (1 - crack);
        const base = world.type === 'ember' ? [255, 110, 26] : [255, 76, 34];
        const glowR = base[0] * crack + core * 255 + pool * 235;
        const glowG = base[1] * crack + core * 208 + pool * 118;
        const glowB = base[2] * crack + core * 120 + pool * 30;
        img.data[i] = Math.min(255, col[0] * light + glowR * (0.35 + crack * 0.75 + pool * 0.6));
        img.data[i + 1] = Math.min(255, col[1] * light + glowG * (0.3 + crack * 0.7 + pool * 0.55));
        img.data[i + 2] = Math.min(255, col[2] * light + glowB * (0.25 + crack * 0.6 + pool * 0.5));
        img.data[i + 3] = 255;
        continue;
      }
      if (world.type === 'forge') {
        // Refinery ground: dark rust plates in stepped tones with a
        // warm stain around the industrial complex. No lava cracks —
        // that language belongs to ember worlds alone.
        const plate = Math.floor(clamp01(cont * 1.15 + det * 0.3) * 5) / 5;
        col = mix3(surf.deep, surf.mid, surf.shallow, clamp01(plate + det * 0.16));
        // Panel seams: a rotated plate grid whose joints darken, so
        // the ground reads as joined refinery decking, not rust noise.
        const gx = (dx * 0.9 + dy * 0.44) / 0.16;
        const gy = (-dx * 0.44 + dy * 0.9) / 0.16;
        const fxr = Math.abs(((gx % 1) + 1) % 1 - 0.5);
        const fyr = Math.abs(((gy % 1) + 1) % 1 - 0.5);
        if (fxr > 0.44 || fyr > 0.44) { col[0] *= 0.68; col[1] *= 0.68; col[2] *= 0.68; }
        // Scorch patches: heat-blackened ground where the detail
        // field crests, away from the complex as well as near it.
        if (det > 0.78) { col[0] *= 0.62; col[1] *= 0.6; col[2] *= 0.62; }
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
        // Maria: broad soft dark plains where the continent field
        // sits low — the moon's seas, distinct from crater relief.
        if (cont < 0.34) { col[0] *= 0.74; col[1] *= 0.74; col[2] *= 0.78; }
        // Dust drifts: pale wind streaks riding the detail field.
        const drift = 0.5 + 0.5 * Math.sin(det * 26 + cont * 10);
        if (drift > 0.8) {
          col[0] += (178 - col[0]) * 0.13;
          col[1] += (180 - col[1]) * 0.13;
          col[2] += (188 - col[2]) * 0.13;
        }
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
        const tone = clamp01(band * 0.3 + cont * 0.52 + det * 0.2 + 0.07 * Math.sin(dy * 34 + warpB * 7));
        col = mix3(surf.deep, surf.mid, surf.shallow, tone);
        // Parchment fibre: a fine grain along the bands, and darker
        // ink stains where the continent field crests — the sheet is
        // a material, not a smooth gradient.
        const fibre = 0.92 + det * 0.16;
        col[0] *= fibre; col[1] *= fibre; col[2] *= fibre;
        if (cont > 0.72) { col[0] *= 0.8; col[1] *= 0.78; col[2] *= 0.8; }
        img.data[i] = Math.min(255, col[0] * light);
        img.data[i + 1] = Math.min(255, col[1] * light);
        img.data[i + 2] = Math.min(255, col[2] * light);
        img.data[i + 3] = 255;
        continue;
      }
      // Land-and-sea worlds (ocean, garden).
      const swirl = surf.cloud ? fbmCloud(dx * 3 + dy * 1.4 + o3, dy * 3 - dx * 0.8, 3) : 0;
      const landThreshold = world.type === 'garden' ? 0.45 : 0.52;
      const land = cont > landThreshold;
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
      // --- Material cues for the living worlds ---------------------
      // Sea currents: long streaks riding the continent and detail
      // fields, so the water reads as moving surface, not flat fill.
      if (!land) {
        const streak = 0.5 + 0.5 * Math.sin(cont * 22 + det * 9 + o1);
        const flow = (streak - 0.5) * 0.34;
        col[0] += surf.shallow[0] * flow * 0.4;
        col[1] += surf.shallow[1] * flow * 0.4;
        col[2] += surf.shallow[2] * flow * 0.45;
      }
      // Land relief: the detail field mottles the ground in light
      // and shade, and garden worlds carry darker closed-canopy
      // forest where the cloud field sits high over land.
      if (land) {
        const relief = 0.86 + det * 0.3;
        col[0] *= relief; col[1] *= relief; col[2] *= relief;
        if (world.type === 'garden' && swirl > 0.6) {
          col[0] *= 0.62; col[1] *= 0.78; col[2] *= 0.6;
        }
      }
      // Shore foam: a pale rim hugging the coastline on both sides
      // of the land threshold — the edge where water meets land.
      const shoreDist = Math.abs(cont - landThreshold);
      if (shoreDist < 0.035) {
        const foam = (1 - shoreDist / 0.035) * (land ? 0.3 : 0.55);
        const foamCol = world.type === 'garden' ? [206, 232, 208] : [226, 244, 248];
        col[0] += (foamCol[0] - col[0]) * foam;
        col[1] += (foamCol[1] - col[1]) * foam;
        col[2] += (foamCol[2] - col[2]) * foam;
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
      // Clouds: the swirled field computed above, laid over the lit side.
      if (surf.cloud) {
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
        // Ejecta rays: faint pale streaks thrown outward from the
        // hero craters, brightest on the lit side.
        ctx.strokeStyle = 'rgba(205,208,216,0.10)';
        ctx.lineWidth = Math.max(1.4, cr * 0.07);
        for (let ray = 0; ray < 3; ray += 1) {
          const ra = lang2 + (ray - 1) * 0.85 + (sparkle(px | 0, py | 0, ray * 7 + 1) - 0.5) * 0.5;
          ctx.beginPath();
          ctx.moveTo(px + Math.cos(ra) * cr * 0.9, py + Math.sin(ra) * cr * 0.9);
          ctx.lineTo(px + Math.cos(ra) * cr * 2.3, py + Math.sin(ra) * cr * 2.3);
          ctx.stroke();
        }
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

  // Terminator overlay (environment Step 1): a soft day/night
  // division along the light axis, clipped to the disc and baked
  // over the surface, so every type — not only the living worlds
  // with their hard per-pixel terminator — reads as a lit sphere:
  // the night side deepens toward the dark limb, the band at the
  // terminator stays soft, the day side is untouched. Self-lit
  // worlds (ember, forge) take it at half strength so their lava
  // and furnace glow keep reading through the night side.
  const termStrength = (world.type === 'ember' || world.type === 'forge') ? 0.5 : 1;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.clip();
  const tg = ctx.createLinearGradient(cx - LX * R, cy - LY * R, cx + LX * R, cy + LY * R);
  tg.addColorStop(0, `rgba(2,3,12,${0.42 * termStrength})`);
  tg.addColorStop(0.42, `rgba(2,3,12,${0.30 * termStrength})`);
  tg.addColorStop(0.56, `rgba(2,3,12,${0.10 * termStrength})`);
  tg.addColorStop(0.68, 'rgba(2,3,12,0)');
  tg.addColorStop(1, 'rgba(2,3,12,0)');
  ctx.fillStyle = tg;
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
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

  // Atmosphere rim: a thin lit edge plus a faint outer halo —
  // painted on its OWN cached layer (environment Step 1), not into
  // the face, so a later step can breathe its intensity per frame
  // without rebaking the planet. drawWorld composites it over the
  // face, under the ring's front half.
  const rim = document.createElement('canvas');
  rim.width = size;
  rim.height = size;
  const rctx = rim.getContext('2d');
  rctx.save();
  const halo = rctx.createRadialGradient(cx, cy, R * 0.98, cx, cy, R * 1.1);
  halo.addColorStop(0, 'rgba(0,0,0,0)');
  halo.addColorStop(0.55, `rgba(${STAR_RIM[0]},${STAR_RIM[1]},${STAR_RIM[2]},0.17)`);
  halo.addColorStop(1, 'rgba(0,0,0,0)');
  rctx.fillStyle = halo;
  rctx.fillRect(0, 0, size, size);
  rctx.beginPath();
  rctx.arc(cx, cy, R - 1, 0, Math.PI * 2);
  rctx.strokeStyle = type.cloud;
  rctx.globalAlpha = 0.6;
  rctx.lineWidth = 4;
  rctx.stroke();
  // The bright limb: the rim blazes where the light grazes it, like the
  // cyan edge on the Earth reference. Centred on the light's direction.
  const lang = Math.atan2(LY, LX);
  rctx.globalAlpha = 0.22;
  rctx.lineWidth = 9;
  rctx.beginPath();
  rctx.arc(cx, cy, R - 1, lang - 1.15, lang + 1.15);
  rctx.stroke();
  rctx.globalAlpha = 0.9;
  rctx.lineWidth = 3;
  rctx.strokeStyle = world.type === 'ocean' ? '#8fe3ff' : type.cloud;
  rctx.beginPath();
  rctx.arc(cx, cy, R - 1, lang - 1.15, lang + 1.15);
  rctx.stroke();
  rctx.restore();

  // Cloud layer (environment Step 2): the living worlds' cloud
  // swirls on their own cached canvas, so drawWorld can turn them
  // slowly over the face. It samples the SAME swirl field the face
  // pass uses, shaded by the same light, at low alpha — the drift
  // reads as weather, and the slow turn never fights the baked
  // terminator. Baked once, like every layer here.
  let cloud = null;
  if (surf.cloud) {
    cloud = document.createElement('canvas');
    cloud.width = size;
    cloud.height = size;
    const cg = cloud.getContext('2d');
    const cimg = cg.createImageData(size, size);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const dx = (x - cx) / R;
        const dy = (y - cy) / R;
        const d2 = dx * dx + dy * dy;
        if (d2 > 1) continue;
        const nz = Math.sqrt(1 - d2);
        const diff = Math.max(0, dx * LX + dy * LY + nz * 0.62);
        const swirl = fbmCloud(dx * 3 + dy * 1.4 + o3, dy * 3 - dx * 0.8, 3);
        const cover = Math.min(1, Math.max(0, (swirl - 0.52) / 0.3));
        if (cover <= 0) continue;
        const i = (y * size + x) * 4;
        cimg.data[i] = 232;
        cimg.data[i + 1] = 242;
        cimg.data[i + 2] = 255;
        cimg.data[i + 3] = cover * (0.06 + 0.22 * diff) * 255;
      }
    }
    cg.putImageData(cimg, 0, 0);
  }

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
  return { main, front, rim, cloud };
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
  // Environment Step 2: the living layers move. Every phase and
  // speed derives from the world's seed and the game clock — pure
  // functions of (seed, timeSec), no per-frame allocation, and
  // frozen while the game is paused, because timeSec is
  // accumulated game time. Taken worlds keep their still,
  // drained treatment: no cloud, no rim, no pulse.
  let wphase = 0;
  if (!taken) {
    const wseed = hashString(`${world.name}|${world.id}|anim`);
    wphase = (wseed % 628) / 100;
    if (sprite.cloud) {
      // Cloud drift: the swirl layer turns slowly over the face,
      // a full turn in roughly twenty minutes.
      const cAng = timeSec * 0.006 * (0.8 + 0.4 * (((wseed >> 3) % 100) / 100)) + wphase;
      ctx.save();
      ctx.rotate(cAng);
      ctx.globalAlpha = effAlpha * 0.9;
      ctx.drawImage(sprite.cloud, -box / 2, -box / 2, box, box);
      ctx.restore();
    }
    if (sprite.rim) {
      // Rim breathing: the atmosphere layer's intensity pulses
      // gently (±8%), turning a hair against the clouds so the
      // layers carry a slight parallax.
      const breath = 0.84 + 0.16 * (0.5 + 0.5 * Math.sin(timeSec * 0.45 + wphase * 1.7));
      ctx.save();
      ctx.rotate(-timeSec * 0.002 + wphase * 0.1);
      ctx.globalAlpha = effAlpha * breath;
      ctx.drawImage(sprite.rim, -box / 2, -box / 2, box, box);
      ctx.restore();
    }
    ctx.globalAlpha = effAlpha;
  }
  if (sprite.front) ctx.drawImage(sprite.front, -box / 2, -box / 2, box, box);
  // Detail reveals itself as the disc grows: full by ~190 px radius.
  const detailAlpha = taken ? 0 : clamp01((radius - 80) / 110);
  if (detailAlpha > 0.01) {
    ctx.globalAlpha = effAlpha * detailAlpha;
    ctx.drawImage(getDetailSprite(world), -box / 2, -box / 2, box, box);
    // Ember and forge detail is emissive — vent cracks and work
    // lights — and pulses on the game clock through an additive
    // re-draw of the same cached layer (peak +18%, floored +2%).
    if (world.type === 'ember' || world.type === 'forge') {
      const pulse = 0.10 + 0.08 * Math.sin(timeSec * 1.3 + wphase);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = effAlpha * detailAlpha * pulse;
      ctx.drawImage(getDetailSprite(world), -box / 2, -box / 2, box, box);
      ctx.restore();
    }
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

// Smoke blob sprite (environment Step 7 guard pass): the wall's
// smoke used to build a fresh radial gradient per blob per frame.
// One baked sprite with the same falloff replaces them all — the
// per-frame smoke path is now drawImage only.
const smokeSprite = (() => {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const sctx = c.getContext('2d');
  const g = sctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, 'rgba(24,10,10,0.34)');
  g.addColorStop(1, 'rgba(24,10,10,0)');
  sctx.fillStyle = g;
  sctx.fillRect(0, 0, 256, 256);
  return c;
})();

const embers = [];
{
  const rng = mulberry32(777);
  for (let i = 0; i < 46; i += 1) {
    embers.push({ aOff: range(rng, -1.4, 1.4), ph: rng(), speed: range(rng, 0.5, 1.4), size: range(rng, 1.5, 3.6) });
  }
}

// Ember glow sprite (environment Step 4): one baked radial glow
// shared by every spark in the fixed ember pool.
const emberGlow = (() => {
  const c = document.createElement('canvas');
  c.width = 48;
  c.height = 48;
  const g2 = c.getContext('2d');
  const g = g2.createRadialGradient(24, 24, 1, 24, 24, 23);
  g.addColorStop(0, 'rgba(255,240,200,0.9)');
  g.addColorStop(0.35, 'rgba(255,180,80,0.5)');
  g.addColorStop(1, 'rgba(255,120,30,0)');
  g2.fillStyle = g;
  g2.fillRect(0, 0, 48, 48);
  return c;
})();

// Flame tongues (environment Step 3): pre-baked flame strips in a
// few seeded variants — tapered, curved silhouettes with the heat
// gradient baked in — plus a fixed table of world-space anchors,
// so each tongue stays attached to the same stretch of front as
// the camera moves and the wall expands. Per frame the tongues
// are plain drawImage calls: no gradients, no allocation.
const tongueSprites = [];
{
  const rng = mulberry32(90210);
  for (let v = 0; v < 5; v += 1) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const bctx = c.getContext('2d');
    const bend = range(rng, -16, 16);
    const fat = range(rng, 0.8, 1.15);
    const shape = (scale, alpha) => {
      const g = bctx.createLinearGradient(6, 64, 250, 64);
      g.addColorStop(0, `rgba(255,238,180,${0.95 * alpha})`);
      g.addColorStop(0.35, `rgba(255,166,54,${0.75 * alpha})`);
      g.addColorStop(0.75, `rgba(255,102,26,${0.38 * alpha})`);
      g.addColorStop(1, 'rgba(255,80,16,0)');
      bctx.fillStyle = g;
      bctx.beginPath();
      bctx.moveTo(6, 64 - 10 * scale);
      bctx.bezierCurveTo(60, 64 - 40 * fat * scale, 150, 64 - 26 * scale + bend * 0.4, 250, 64 + bend * scale);
      bctx.bezierCurveTo(150, 64 + 24 * scale + bend * 0.4, 60, 64 + 38 * fat * scale, 6, 64 + 10 * scale);
      bctx.closePath();
      bctx.fill();
    };
    shape(1.18, 0.35); // soft outer body
    shape(0.82, 0.9); // bright core
    tongueSprites.push(c);
  }
}

const tongueAnchors = [];
{
  const rng = mulberry32(424243);
  let a = 0;
  while (a < Math.PI * 2) {
    a += range(rng, 0.028, 0.075);
    tongueAnchors.push({
      ang: a,
      variant: Math.floor(rng() * tongueSprites.length) % tongueSprites.length,
      len: range(rng, 0.75, 1.3),
      wid: range(rng, 0.8, 1.25),
      phase: rng() * Math.PI * 2,
    });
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
    ctx.drawImage(smokeSprite, sx - r, sy - r, r * 2, r * 2);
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
  // Heat shimmer (environment Step 4): the deep glow layer drawn
  // once more along the front, offset a few pixels along the
  // outward direction with the offset oscillating per point, so
  // the halo wobbles like hot air. Cached sprite and arithmetic
  // offsets only — no pixel displacement, no shaders, no
  // readback — and it stays bound to the front.
  ctx.globalAlpha = 0.32;
  for (let i = 0; i < points.length; i += 3) {
    const p = points[i];
    let ux = p.x - starP.x;
    let uy = p.y - starP.y;
    const ul = Math.hypot(ux, uy) || 1;
    ux /= ul;
    uy /= ul;
    const wob = Math.sin(timeSec * 2.2 + i * 0.8) * 7 * p.scale;
    const r = Math.max(3, 132 * p.scale);
    ctx.drawImage(flameBlobs[0], p.x + ux * wob - r, p.y + uy * wob - r, r * 2, r * 2);
  }
  ctx.globalAlpha = 1;
  // Tongues: pre-baked flame strips on seeded world-space anchors,
  // licking away from the star, outward. Each base sits on the
  // boiling edge (the front's own displacement), each length
  // breathes slowly on its own phase, and a slow global pulse
  // rides on top — no per-frame gradients, alpha capped per tongue.
  const wallPulse = 0.9 + 0.1 * Math.sin(timeSec * 0.5);
  for (const t of tongueAnchors) {
    const p = projectToScreen(ship, Math.cos(t.ang) * wall.radius, Math.sin(t.ang) * wall.radius);
    if (!p.visible) continue;
    let ux = p.x - starP.x;
    let uy = p.y - starP.y;
    const ul = Math.hypot(ux, uy) || 1;
    ux /= ul;
    uy /= ul;
    const boil = Math.sin(t.ang * 22 + timeSec * 1.35) * 11 + Math.sin(t.ang * 47 - timeSec * 2.15) * 6.5;
    const bx = p.x + ux * boil * p.scale;
    const by = p.y + uy * boil * p.scale;
    if (bx < -320 || bx > VIEW_W + 320 || by < -320 || by > VIEW_H + 320) continue;
    const flick = 0.84 + 0.16 * Math.sin(timeSec * 1.1 + t.phase);
    const len = Math.max(8, 210 * t.len * flick * p.scale);
    const wid = len * 0.52 * t.wid;
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(Math.atan2(uy, ux));
    ctx.globalAlpha = 0.85 * wallPulse;
    ctx.drawImage(tongueSprites[t.variant], 0, -wid / 2, len, wid);
    ctx.restore();
  }
  // Embers thrown off the front, drifting outward and fading
  // (environment Step 4): the fixed seeded pool renders as a baked
  // glow sprite around a hot core, brightness flickering per ember
  // on its own seeded phase. Pool size, seeds and trajectories are
  // unchanged; alpha is capped per ember.
  ctx.fillStyle = '#ffc46b';
  for (const e of embers) {
    const life = (timeSec * 0.14 * e.speed + e.ph) % 1;
    const a = baseAngle + e.aOff;
    const rr = wall.radius + life * 700;
    const p = projectToScreen(ship, Math.cos(a) * rr, Math.sin(a) * rr);
    if (!p.visible) continue;
    const fade = 1 - life;
    const glowR = Math.max(2, e.size * p.scale * 5);
    ctx.globalAlpha = fade * 0.5 * (0.7 + 0.3 * Math.sin(timeSec * 3 + e.ph * 17));
    ctx.drawImage(emberGlow, p.x - glowR, p.y - glowR, glowR * 2, glowR * 2);
    ctx.globalAlpha = fade * 0.85;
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

// --- The ship -------------------------------------------------------
// The ship's artwork is baked by ship-art.js (createShipArt) into
// three layers — rear glow, hull, emissive — and composited here
// under the ship's one transform. The art is created once and
// cached; nothing is baked per frame. The module paints in this
// file's own ship frame (650 x 460 logical units, the origin at
// logical (400, 230)); ART_UNIT converts baked pixels back to local
// units — the single rendering offset between the art and the game.
// Position, banking, harvest shake, axis and the 0.80 scale are the
// same transform the ship has always used, so the emitter math in
// shipEmitterScreen above still describes the drawn ship exactly.
//
// Dynamic engine effects draw around the static composite, under
// the same transform, in this order: the exhaust particle trail and
// the three thruster plumes (behind everything), the rear glow, the
// hull, the emissive cores, and finally the ring's pulse glow above
// the hull. Everything is a function of the game's clock and the
// actual thrust state — no random values, no shadowBlur; the two
// glow sprites are painted once and reused.

const SHIP_ART_W = 1300;
const SHIP_ART_H = 920;
const ART_UNIT = 650 / SHIP_ART_W;
let shipArt = null;
let glowSprite = null;
let ringPulseSprite = null;
// Smoothed thrust level (0..1): spools up and settles down over a
// fraction of a second so the plumes never pop. Driven purely by
// timeSec deltas and ship.thrusting.
let plumeLevel = 0;
let plumeLastT = 0;

const hash01 = (n) => {
  const h = Math.imul(n ^ 0x5bf03635, 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

// A soft round glow dot, painted once, reused for every trail mote.
function makeGlowSprite() {
  const c = document.createElement('canvas');
  c.width = 48;
  c.height = 48;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(24, 24, 1, 24, 24, 24);
  grad.addColorStop(0, 'rgba(220,240,255,0.9)');
  grad.addColorStop(0.4, 'rgba(130,200,255,0.45)');
  grad.addColorStop(1, 'rgba(80,140,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 48, 48);
  return c;
}

// The ring's pulse glow, painted once in the art's own device frame
// (halo + blurred rim at engineCenter) and drawn per frame above
// the hull with a slowly breathing alpha. The blur happens here, at
// bake time — never in the frame loop.
function makeRingPulseSprite(art) {
  const c = document.createElement('canvas');
  c.width = art.width;
  c.height = art.height;
  const g = c.getContext('2d');
  // The bake scale comes from the requested art size, NOT the
  // returned canvas size — createShipArt crops its layers, so the
  // returned width is smaller than the bake's device frame. The
  // origin is in returned-canvas pixels, which is what places the
  // logical frame correctly on the cropped canvas.
  const sx = SHIP_ART_W / 650;
  const sy = SHIP_ART_H / 460;
  g.setTransform(sx, 0, 0, sy, art.originX, art.originY);
  const { x, y, r } = art.engineCenter;
  const halo = g.createRadialGradient(x, y, 20, x, y, 185);
  halo.addColorStop(0, 'rgba(25,232,220,0.30)');
  halo.addColorStop(0.55, 'rgba(25,200,220,0.12)');
  halo.addColorStop(1, 'rgba(25,200,220,0)');
  g.fillStyle = halo;
  g.fillRect(x - 200, y - 200, 400, 400);
  g.save();
  g.filter = 'blur(7px)';
  g.strokeStyle = 'rgba(25,232,220,0.85)';
  g.lineWidth = 9;
  g.beginPath();
  g.ellipse(x, y, r * 0.55, r, 0, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = 'rgba(170,255,250,0.6)';
  g.lineWidth = 3.5;
  g.beginPath();
  g.ellipse(x, y, (r - 8) * 0.55, r - 8, 0, 0, Math.PI * 2);
  g.stroke();
  g.restore();
  return c;
}

// Three blue exhaust plumes, one per thruster port, tapered cones
// streaming sternward. Length and brightness follow the smoothed
// thrust level; the flicker is a fixed function of game time and
// the port's own phase — deterministic, never random.
function drawPlumes(ctx, ports, level, timeSec) {
  for (const port of ports) {
    const flick = 0.93 + 0.07 * Math.sin(timeSec * 29 + port.y * 0.7);
    const len = port.r * (2.0 + 4.8 * level) * flick;
    const alpha = 0.16 + 0.84 * level;
    const grad = ctx.createLinearGradient(port.x, 0, port.x - len, 0);
    grad.addColorStop(0, `rgba(240,252,255,${0.85 * alpha})`);
    grad.addColorStop(0.25, `rgba(130,210,255,${0.5 * alpha})`);
    grad.addColorStop(1, 'rgba(70,120,255,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(port.x, port.y - port.r * 0.55);
    ctx.lineTo(port.x - len, port.y - port.r * 0.28);
    ctx.lineTo(port.x - len, port.y + port.r * 0.28);
    ctx.lineTo(port.x, port.y + port.r * 0.55);
    ctx.closePath();
    ctx.fill();
    // The hot inner cone: shorter, narrower, whiter.
    ctx.fillStyle = `rgba(235,250,255,${0.5 * alpha})`;
    ctx.beginPath();
    ctx.moveTo(port.x, port.y - port.r * 0.30);
    ctx.lineTo(port.x - len * 0.55, port.y - port.r * 0.13);
    ctx.lineTo(port.x - len * 0.55, port.y + port.r * 0.13);
    ctx.lineTo(port.x, port.y + port.r * 0.30);
    ctx.closePath();
    ctx.fill();
  }
}

// A short exhaust trail: a fixed pool of motes cycling sternward
// from the ports, each one's age a pure function of game time and
// its index — bounded work, nothing accumulates, and the whole
// stream fades with the thrust level.
const TRAIL_COUNT = 36;
const TRAIL_CYCLE = 1.15;
function drawTrail(ctx, ports, level, timeSec) {
  if (level < 0.02) return;
  for (let k = 0; k < TRAIL_COUNT; k += 1) {
    const port = ports[k % ports.length];
    const age = (timeSec + (k * TRAIL_CYCLE) / TRAIL_COUNT) % TRAIL_CYCLE;
    const frac = age / TRAIL_CYCLE;
    const x = port.x - 26 - frac * 300;
    const y = port.y + (hash01(k * 3 + 1) - 0.5) * 12 * frac + Math.sin(timeSec * 3 + k) * 1.6 * frac;
    const size = 4 + frac * 13;
    ctx.globalAlpha = level * (1 - frac) * (1 - frac) * 0.42;
    ctx.drawImage(glowSprite, x - size / 2, y - size / 2, size, size);
  }
  ctx.globalAlpha = 1;
}

export function drawShip(ctx, ship, harvest, timeSec) {
  if (!shipArt) {
    shipArt = createShipArt({ width: SHIP_ART_W, height: SHIP_ART_H, seed: 47 });
    glowSprite = makeGlowSprite();
    ringPulseSprite = makeRingPulseSprite(shipArt);
  }
  const shake = harvest.channelWorld ? Math.sin(timeSec * 31) * 1.6 : 0;
  const dtF = Math.min(0.05, Math.max(0, timeSec - plumeLastT));
  plumeLastT = timeSec;
  plumeLevel += ((ship.thrusting ? 1 : 0) - plumeLevel) * Math.min(1, dtF * 14);
  if (plumeLevel < 0.001) plumeLevel = ship.thrusting ? plumeLevel : 0;
  ctx.save();
  ctx.translate(SHIP_DRAW_X, SHIP_DRAW_Y);
  ctx.rotate(ship.banking);
  ctx.translate(shake, 0);
  ctx.rotate(SHIP_AXIS);
  ctx.scale(SHIP_TUNE.scale, SHIP_TUNE.scale);
  const w = shipArt.width * ART_UNIT;
  const h = shipArt.height * ART_UNIT;
  const x = -shipArt.originX * ART_UNIT;
  const y = -shipArt.originY * ART_UNIT;
  // Behind the hull: trail, plumes, then the baked rear glow.
  ctx.globalCompositeOperation = 'lighter';
  drawTrail(ctx, shipArt.thrusterPorts, plumeLevel, timeSec);
  drawPlumes(ctx, shipArt.thrusterPorts, plumeLevel, timeSec);
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(shipArt.rearGlow, x, y, w, h);
  ctx.drawImage(shipArt.hull, x, y, w, h);
  // On top: the emissive cores, then the ring's breathing pulse.
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(shipArt.emissive, x, y, w, h);
  // While the beam channels, the emitter blister glints — the
  // beam's source made visible on the hull, in the same additive
  // pass as the emissive cores, pulsing on the game clock.
  if (harvest && harvest.channelWorld) {
    ensureBeamSprites();
    ctx.globalAlpha = 0.45 + 0.25 * Math.sin(timeSec * 23);
    ctx.drawImage(emitterGlintSprite, EMITTER_LOCAL.x - 22, EMITTER_LOCAL.y - 22, 44, 44);
    ctx.globalAlpha = 1;
  }
  ctx.globalAlpha = 0.15 + 0.05 * Math.sin(timeSec * 2.1);
  ctx.drawImage(ringPulseSprite, x, y, w, h);
  ctx.globalAlpha = 1;
  // The name last, as a screen-space overlay: anchored to the hull
  // but counter-rotated, so it reads horizontal at any rotation.
  ctx.globalCompositeOperation = 'source-over';
  drawShipLabel(ctx, shipArt, ship.banking + SHIP_AXIS);
  ctx.restore();
}

// The ship's name, drawn per frame (text is cheap; baking it into
// the hull tied its readability to one fixed axis). It is anchored
// to the hull at the art's labelAnchor — inside the ship transform,
// so it follows position, banking shake and scale — and
// counter-rotated by the ship's total screen rotation (banking +
// axis), so the glyphs stay horizontal in screen space no matter
// how the hull is turned. Exported for the rotation QA sheet.
export function drawShipLabel(ctx, art, totalAngle) {
  ctx.save();
  ctx.translate(art.labelAnchor.x, art.labelAnchor.y);
  ctx.rotate(-totalAngle);
  ctx.font = 'bold 17px monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(10,16,28,0.35)';
  ctx.fillText('LC-47 · PETA', 1.2, 1.2);
  ctx.fillStyle = 'rgba(228,238,252,0.85)';
  ctx.fillText('LC-47 · PETA', 0, 0);
  ctx.restore();
}

// --- Beams ------------------------------------------------------------------

// --- Harvest beam sprites ----------------------------------------------
// The channel beam is drawn from sprites baked once and reused:
// a soft gold glow (the tether), a bright core that grows with
// channel progress, one pulse blob that rides the core toward the
// world, and a radial dot for the contact glow at the rim. Each is
// painted pointing +x with its origin at the left-centre, so a
// frame draw is one translate/rotate/stretch per layer. Additive
// blending with capped alphas; flicker comes from the game clock.
// No per-frame painting, no shadowBlur, no random values.
let beamGlowSprite = null;
let beamCoreSprite = null;
let beamPulseSprite = null;
let beamDotSprite = null;
let emitterGlintSprite = null;

function beamStrip(width, height, stops) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const g = c.getContext('2d');
  const hg = g.createLinearGradient(0, 0, width, 0);
  for (const [at, col] of stops) hg.addColorStop(at, col);
  g.fillStyle = hg;
  g.fillRect(0, 0, width, height);
  const vg = g.createLinearGradient(0, 0, 0, height);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(0.5, 'rgba(0,0,0,1)');
  vg.addColorStop(1, 'rgba(0,0,0,0)');
  g.globalCompositeOperation = 'destination-in';
  g.fillStyle = vg;
  g.fillRect(0, 0, width, height);
  return c;
}

function beamBlob(size, inner, outer) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  rg.addColorStop(0, inner);
  rg.addColorStop(1, outer);
  g.fillStyle = rg;
  g.fillRect(0, 0, size, size);
  return c;
}

function ensureBeamSprites() {
  if (beamGlowSprite) return;
  beamGlowSprite = beamStrip(256, 64, [
    [0, 'rgba(255,180,70,0)'],
    [0.12, 'rgba(255,190,80,0.50)'],
    [1, 'rgba(255,205,90,0.75)'],
  ]);
  beamCoreSprite = beamStrip(256, 24, [
    [0, 'rgba(255,240,200,0)'],
    [0.10, 'rgba(255,244,205,0.85)'],
    [1, 'rgba(255,250,220,0.95)'],
  ]);
  beamPulseSprite = beamBlob(64, 'rgba(255,246,215,0.95)', 'rgba(255,200,80,0)');
  beamDotSprite = beamBlob(64, 'rgba(255,230,160,0.9)', 'rgba(255,190,70,0)');
  emitterGlintSprite = beamBlob(64, 'rgba(255,250,225,1)', 'rgba(255,210,100,0)');
}

// The channel beam itself: a dim tether over the full span, a
// bright core that grows from the emitter toward the world as
// channelProgress runs 0→1, and one restrained pulse riding the
// span toward the world. Drawn additively; the caller restores
// state. Endpoints are recomputed by the caller every frame, so
// the beam follows the ship without detaching.
// The beam's contact geometry, as a pure function so it can be
// unit-tested: the rim point on the centre-to-emitter axis at
// 0.98 of the disc radius. One geometry for both cases — outside
// the disc it is the near rim; inside it (the emitter often
// projects onto the face at harvest range) it is the rim the beam
// reaches outward. Returns null when the emitter sits (nearly) on
// the centre, where no direction exists.
export function beamContactPoint(cx, cy, discR, ex, ey) {
  const dx = ex - cx;
  const dy = ey - cy;
  const dl = Math.hypot(dx, dy);
  if (dl <= 1) return null;
  return { x: cx + (dx / dl) * discR * 0.98, y: cy + (dy / dl) * discR * 0.98 };
}

function drawHarvestBeam(ctx, x1, y1, x2, y2, progress, timeSec) {
  ensureBeamSprites();
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 4) return;
  const ang = Math.atan2(dy, dx);
  const flick = 0.92 + 0.08 * Math.sin(timeSec * 23 + len * 0.05);
  const prog = Math.min(1, Math.max(0, progress));
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.translate(x1, y1);
  ctx.rotate(ang);
  ctx.globalAlpha = 0.30 * flick;
  ctx.drawImage(beamGlowSprite, 0, -32, len, 64);
  const coreLen = Math.max(2, len * prog);
  ctx.globalAlpha = 0.78 * flick;
  ctx.drawImage(beamCoreSprite, 0, -12, coreLen, 24);
  const pt = (timeSec * 0.85) % 1;
  ctx.globalAlpha = 0.55 * Math.sin(Math.PI * pt);
  ctx.drawImage(beamPulseSprite, pt * len * 0.94 - 30, -15, 60, 30);
  ctx.restore();
  // Contact glow where the beam meets the rim.
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.55 * flick;
  ctx.drawImage(beamDotSprite, x2 - 26, y2 - 26, 52, 52);
  ctx.restore();
}

// --- Beam volume ------------------------------------------------------
// A beam drawn as a tapered volume, not a flat line: a soft glow
// underlay, a body whose cross-gradient sets a bright core band off
// centre toward the light side, a thin core line riding that side,
// and flow bands travelling the axis on game time. Endpoints, widths
// and colours stay with the caller — this helper only gives the beam
// thickness and depth. bandDir +1 travels source→target, −1 reverses.
function beamVolume(ctx, x0, y0, x1, y1, w0, w1, rgb, timeSec, bandCount, bandDir, bandAlpha, bandWidth, bandRgb) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  let px = -dy / len;
  let py = dx / len;
  if (py > 0) { px = -px; py = -py; } // the light side faces up-screen
  const [r, g, b] = rgb;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.strokeStyle = `rgba(${r},${g},${b},0.10)`;
  ctx.lineWidth = Math.max(w0, w1) * 2.6;
  ctx.stroke();
  ctx.strokeStyle = `rgba(${r},${g},${b},0.16)`;
  ctx.lineWidth = Math.max(w0, w1) * 1.7;
  ctx.stroke();
  // Tapered body, cross-gradient: clear edges, bright core band set
  // toward the light side of centre.
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  const gw = Math.max(w0, w1);
  const grad = ctx.createLinearGradient(mx - px * gw, my - py * gw, mx + px * gw, my + py * gw);
  grad.addColorStop(0, `rgba(${r},${g},${b},0)`);
  grad.addColorStop(0.34, `rgba(${r},${g},${b},0.52)`);
  grad.addColorStop(0.60, 'rgba(255,255,255,0.88)');
  grad.addColorStop(0.78, `rgba(${r},${g},${b},0.5)`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(x0 + px * w0 / 2, y0 + py * w0 / 2);
  ctx.lineTo(x1 + px * w1 / 2, y1 + py * w1 / 2);
  ctx.lineTo(x1 - px * w1 / 2, y1 - py * w1 / 2);
  ctx.lineTo(x0 - px * w0 / 2, y0 - py * w0 / 2);
  ctx.closePath();
  ctx.fill();
  // Saturated core along the axis, so the beam keeps its colour
  // identity against bright planet faces, then the white core line
  // riding the light side on top of it.
  ctx.strokeStyle = `rgba(${r},${g},${b},0.85)`;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.8)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x0 + px * w0 * 0.16, y0 + py * w0 * 0.16);
  ctx.lineTo(x1 + px * w1 * 0.16, y1 + py * w1 * 0.16);
  ctx.stroke();
  // Flow bands: short cross-ticks travelling the axis on game time,
  // swelling in and out at the ends so the motion reads as flow.
  ctx.lineWidth = bandWidth;
  for (let k = 0; k < bandCount; k += 1) {
    const phase = (timeSec * 0.85 + k / bandCount) % 1;
    const t = bandDir < 0 ? 1 - phase : phase;
    const bx = x0 + dx * t;
    const by = y0 + dy * t;
    const half = (w0 + (w1 - w0) * t) * 0.46;
    const env = Math.pow(Math.sin(Math.PI * phase), 1.2);
    ctx.strokeStyle = `rgba(${bandRgb},${(bandAlpha * env).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(bx - px * half, by - py * half);
    ctx.lineTo(bx + px * half, by + py * half);
    ctx.stroke();
  }
  ctx.restore();
}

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
      // The scan as a volume: thin and coherent, survey bands riding
      // it from ship to planet. Same emitter, same contact point.
      beamVolume(ctx, e.x, e.y, cxp, cyp, 5.5, 8.5, [120, 225, 255], timeSec, 3, 1, 0.55, 2, '235,252,255');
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
      // The channel beam runs from the ship's emitter to the
      // world's NEAR RIM — the point on the rendered disc's edge
      // closest to the emitter — and never crosses the face toward
      // the centre. The disc radius is the one drawWorld renders
      // (PLANET_RADIUS × projection scale); the progress ring
      // below stays on the EFFECT_RADIUS circle, as before.
      const discR = PLANET_RADIUS[world.type] * p.scale;
      const pr = EFFECT_RADIUS[world.ring] * p.scale;
      const e = shipEmitterScreen(ship, harvest, timeSec);
      const contact = beamContactPoint(p.x, p.y, discR, e.x, e.y);
      if (contact) {
        drawHarvestBeam(ctx, e.x, e.y, contact.x, contact.y, harvest.channelProgress, timeSec);
      }
      ctx.save();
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
  // Floating pay numbers drift up from the world they came from —
  // or, for a completed harvest, from the rim point the beam
  // struck (the floater carries its world and rim direction).
  for (const fp of harvest.floatingPays) {
    const p = projectToScreen(ship, fp.x, fp.y);
    if (!p.visible) continue;
    let ax = p.x;
    let ay = p.y;
    if (fp.world && fp.rimX !== undefined) {
      const pe = projectToScreen(ship, fp.world.x + fp.rimX * 100, fp.world.y + fp.rimY * 100);
      let sx = pe.x - p.x;
      let sy = pe.y - p.y;
      const sl = Math.hypot(sx, sy);
      if (sl > 0) {
        sx /= sl; sy /= sl;
        const discR = PLANET_RADIUS[fp.world.type] * p.scale;
        ax = p.x + sx * (discR + 26);
        ay = p.y + sy * (discR + 26);
      }
    }
    ctx.save();
    ctx.globalAlpha = Math.min(1, fp.life);
    ctx.font = 'bold 38px monospace';
    ctx.textAlign = 'center';
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(6,8,20,0.85)';
    ctx.strokeText(fp.text, ax, ay - (2.2 - fp.life) * 60);
    ctx.fillStyle = '#ffd65a';
    ctx.fillText(fp.text, ax, ay - (2.2 - fp.life) * 60);
    ctx.restore();
  }
}

// --- One frame ---------------------------------------------------------------

export function renderFrame(ctx, game, dt, timeSec) {
  const { ship, sector, wall, harvest } = game;
  drawNebula(ctx, game, timeSec);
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
