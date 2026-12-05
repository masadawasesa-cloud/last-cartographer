// ship-art.js — baked artwork for the ark LC-47 "PETA".
//
// The ship is painted ONCE into layered offscreen canvases — a rear
// glow, the hull, and an emissive top layer — and the renderer
// composites the layers per frame. All painting happens here, at
// bake time; nothing in this module runs per frame.
//
// Coordinate convention: the module paints in the game's own ship
// frame (the one render.js uses) — origin at the ship's anchor, +x
// along the hull axis toward the bow, the ring engine centred at
// (-24, 0), the three thruster bells on the stern face at x = -152.
// The logical frame is 650 x 460 units with the origin at logical
// (400, 230); width/height scale it to device pixels, and originX /
// originY give the origin's device-pixel position, so a renderer
// draws every layer at (-originX, -originY) under the ship's
// transform and then scales by (width / 650, height / 460) — or,
// equivalently, bakes at the game's working scale directly.
//
// Deterministic: all variation comes from a local seeded PRNG
// (mulberry32). Identical width, height and seed produce identical
// layers. No Math.random, no global state.

// mulberry32: a small seeded PRNG, local to each bake.
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Ship geometry, mirroring render.js so the art lands exactly where
// the game's math expects it: the ring, the bells, the emitter.
const RING_R = 94;
const SHIP_BELLS = [{ v: -44, r: 20 }, { v: 20, r: 28 }, { v: 52, r: 22 }];
const EMITTER_LOCAL = { x: 14, y: -122 };
function hullRadiusAt(u) {
  const stations = [[-150, 76], [-25, 82], [25, 80], [150, 42]];
  for (let i = 0; i < stations.length - 1; i += 1) {
    const [u0, r0] = stations[i];
    const [u1, r1] = stations[i + 1];
    if (u >= u0 && u <= u1) return r0 + (r1 - r0) * ((u - u0) / (u1 - u0));
  }
  return u < 0 ? 78 : 42;
}

const LOGICAL_W = 650;
const LOGICAL_H = 460;
const LOGICAL_OX = 400;
const LOGICAL_OY = 230;

// The rear glow layer: the ring's soft cyan halo and blurred rim,
// plus the engines' ambient halo — every static glow that belongs
// behind the hull. (Exhaust cones are dynamic; they are not baked.)
function paintRearGlow(g) {
  const halo = g.createRadialGradient(-24, 0, 20, -24, 0, 185);
  halo.addColorStop(0, 'rgba(25,232,220,0.44)');
  halo.addColorStop(0.55, 'rgba(25,200,220,0.17)');
  halo.addColorStop(1, 'rgba(25,200,220,0)');
  g.fillStyle = halo;
  g.fillRect(-220, -200, 400, 400);
  g.save();
  g.filter = 'blur(7px)';
  g.strokeStyle = 'rgba(25,232,220,0.85)';
  g.lineWidth = 9;
  g.beginPath();
  g.ellipse(-24, 0, RING_R * 0.55, RING_R, 0, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = 'rgba(170,255,250,0.6)';
  g.lineWidth = 3.5;
  g.beginPath();
  g.ellipse(-24, 0, 86 * 0.55, 86, 0, 0, Math.PI * 2);
  g.stroke();
  g.restore();
  const bellGlow = g.createRadialGradient(-170, 0, 8, -170, 0, 195);
  bellGlow.addColorStop(0, 'rgba(120,200,255,0.30)');
  bellGlow.addColorStop(1, 'rgba(120,200,255,0)');
  g.fillStyle = bellGlow;
  g.fillRect(-380, -200, 420, 400);
}


// The hull layer: every opaque part of the ship, painted in local
// coordinates. Seams follow stations, panels follow the seeded
// field, windows sit on the lit face — detail follows the hull.
function paintShipHull(g, rng) {
  const shade = g.createLinearGradient(0, -135, 0, 135);
  shade.addColorStop(0, '#090c12');
  shade.addColorStop(0.3, '#131926');
  shade.addColorStop(0.55, '#1a2130');
  shade.addColorStop(0.8, '#26314a');
  shade.addColorStop(1, '#35466a');
  const disc = (u, r, fill) => {
    g.fillStyle = fill || shade;
    g.beginPath();
    g.ellipse(u, 0, r * 0.55, r, 0, 0, Math.PI * 2);
    g.fill();
  };
  const slab = (u0, u1, fill) => {
    g.fillStyle = fill || shade;
    g.beginPath();
    g.moveTo(u0, -hullRadiusAt(u0));
    g.lineTo(u1, -hullRadiusAt(u1));
    g.lineTo(u1, hullRadiusAt(u1));
    g.lineTo(u0, hullRadiusAt(u0));
    g.closePath();
    g.fill();
  };
  const hullPath = () => {
    g.beginPath();
    for (let u = 168; u >= -152; u -= 16) {
      const r = hullRadiusAt(Math.max(-150, Math.min(150, u)));
      if (u === 168) g.moveTo(u, -r);
      else g.lineTo(u, -r);
    }
    for (let u = -152; u <= 168; u += 16) {
      const r = hullRadiusAt(Math.max(-150, Math.min(150, u)));
      g.lineTo(u, r);
    }
    g.closePath();
  };

  // -- Bow section: slabs, then the plate-tone alternation.
  for (let u = 148; u >= 36; u -= 8) slab(u, u - 8);
  for (let u = 148, k = 0; u >= 36; u -= 16, k += 1) {
    slab(u, u - 16, k % 2 ? 'rgba(200,214,240,0.07)' : 'rgba(2,4,8,0.16)');
  }
  // Section seams ring the hull at their stations.
  g.strokeStyle = 'rgba(2,4,8,0.85)';
  g.lineWidth = 2.2;
  for (const u of [126, 102, 72, 42]) {
    const r = hullRadiusAt(u);
    g.beginPath();
    g.ellipse(u, 0, r * 0.55, r, 0, 0, Math.PI * 2);
    g.stroke();
  }
  // Longitudinal seams follow the taper, two pairs.
  for (const [f, col, w] of [[0.55, 'rgba(2,4,8,0.6)', 1.5], [-0.55, 'rgba(2,4,8,0.6)', 1.5], [0.22, 'rgba(2,4,8,0.45)', 1.2], [-0.22, 'rgba(2,4,8,0.45)', 1.2]]) {
    g.strokeStyle = col;
    g.lineWidth = w;
    g.beginPath();
    for (let u = 32; u <= 180; u += 12) {
      const y = hullRadiusAt(u) * f;
      if (u === 32) g.moveTo(u, y);
      else g.lineTo(u, y);
    }
    g.stroke();
  }
  // Nose cap and its sensor dome (the dot's glow lives in emissive).
  disc(152, 40);
  g.fillStyle = '#aebdd6';
  g.beginPath();
  g.ellipse(158, 0, 9, 24, 0, 0, Math.PI * 2);
  g.fill();

  // -- The archive ring: back pass, face, struts, ticks, seams, blocks.
  for (let u = 24; u >= -24; u -= 6) disc(u, RING_R, '#0c2733');
  g.fillStyle = '#0a141c';
  g.beginPath();
  g.ellipse(-24, 0, RING_R * 0.55, RING_R, 0, 0, Math.PI * 2);
  g.fill();
  disc(-24, 88);
  g.strokeStyle = 'rgba(10,16,30,0.45)';
  g.lineWidth = 1.6;
  g.beginPath();
  g.ellipse(-24, 0, 88 * 0.55, 88, 0, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = '#5a6c8f';
  g.lineWidth = 5;
  for (const a of [0.5, 1.6, 2.7, 3.6, 4.7, 5.8]) {
    const c = Math.cos(a);
    const sn = Math.sin(a);
    g.beginPath();
    g.moveTo(-24 + c * 88 * 0.55, sn * 88);
    g.lineTo(-24 + c * RING_R * 0.55, sn * RING_R);
    g.stroke();
  }
  g.strokeStyle = '#19e8dc';
  g.lineWidth = 3.6;
  g.beginPath();
  g.ellipse(-24, 0, 91 * 0.55, 91, 0, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = 'rgba(140,240,235,0.6)';
  g.lineWidth = 2;
  for (let i = 0; i < 24; i += 1) {
    const a = (i / 24) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    g.beginPath();
    g.moveTo(-24 + c * RING_R * 0.55, s * RING_R);
    g.lineTo(-24 + c * (RING_R + 7) * 0.55, s * (RING_R + 7));
    g.stroke();
  }
  g.strokeStyle = 'rgba(6,18,22,0.55)';
  g.lineWidth = 2.4;
  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * Math.PI * 2 + 0.13;
    const c = Math.cos(a);
    const s = Math.sin(a);
    g.beginPath();
    g.moveTo(-24 + c * 86 * 0.55, s * 86);
    g.lineTo(-24 + c * RING_R * 0.55, s * RING_R);
    g.stroke();
  }
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2 + 0.39;
    const bx = -24 + Math.cos(a) * 90.5 * 0.55;
    const by = Math.sin(a) * 90.5;
    g.save();
    g.translate(bx, by);
    g.rotate(Math.atan2(Math.cos(a) * 90.5, Math.sin(a) * 90.5 * 0.55) + Math.PI / 2);
    g.fillStyle = '#0d2e38';
    g.fillRect(-6.5, -3.2, 13, 6.4);
    g.fillStyle = 'rgba(140,240,235,0.75)';
    g.fillRect(-6.5, -3.2, 13, 1.3);
    g.restore();
  }

  // -- Stern section: slabs, plate tones, then the panel field over
  // both sections, clipped to the silhouette.
  for (let u = -28; u >= -140; u -= 8) slab(u, u - 8);
  for (let u = -28, k = 0; u >= -140; u -= 16, k += 1) {
    slab(u, u - 16, k % 2 ? 'rgba(200,214,240,0.07)' : 'rgba(2,4,8,0.16)');
  }
  g.save();
  hullPath();
  g.clip();
  // The seeded panel field: a fixed station x flank grid; the seed
  // decides which cells are plated and their tone — same seed, same
  // ship, every time. The ring zone (-32..40) is left to the ring
  // passes, exactly as the old field had it: plating painted there
  // would sit on top of the ring's bright strokes and dim them.
  for (let u = -146; u <= 146; u += 11) {
    if (u > -32 && u < 40) continue;
    for (const f of [-0.72, -0.42, -0.12, 0.18, 0.48]) {
      if (rng() < 0.16) continue;
      const r = hullRadiusAt(u + 5);
      g.fillStyle = rng() > 0.5 ? 'rgba(200,214,240,0.08)' : 'rgba(2,4,8,0.18)';
      g.fillRect(u, f * r, 11, r * 0.26);
      g.fillStyle = 'rgba(6,8,14,0.35)';
      g.fillRect(u, f * r, 11, 1.1);
      g.fillStyle = 'rgba(255,255,255,0.10)';
      g.fillRect(u, (f + 0.26) * r - 1.1, 11, 1.1);
    }
  }
  g.restore();

  // Stern face, keel line.
  const faceGrad = g.createLinearGradient(0, -76, 0, 76);
  faceGrad.addColorStop(0, '#1c2436');
  faceGrad.addColorStop(1, '#0a0d14');
  disc(-150, 76, faceGrad);
  g.strokeStyle = 'rgba(190,205,235,0.25)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(-150, -58);
  g.lineTo(-150, 58);
  g.stroke();

  // -- Radiators: finned panels on the stern flanks.
  const radiator = (pts, tone) => {
    g.fillStyle = tone;
    g.beginPath();
    g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i += 1) g.lineTo(pts[i][0], pts[i][1]);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(230,150,120,0.5)';
    g.lineWidth = 1.4;
    for (let i = 1; i <= 4; i += 1) {
      const t = i / 5;
      g.beginPath();
      g.moveTo(pts[0][0] + (pts[3][0] - pts[0][0]) * t, pts[0][1] + (pts[3][1] - pts[0][1]) * t);
      g.lineTo(pts[1][0] + (pts[2][0] - pts[1][0]) * t, pts[1][1] + (pts[2][1] - pts[1][1]) * t);
      g.stroke();
    }
  };
  radiator([[-142, 78], [-102, 84], [-98, 138], [-138, 132]], '#5a2a20');
  radiator([[-140, -76], [-104, -82], [-108, -116], [-142, -112]], '#3a1c18');

  // -- Directional light wash, clipped to the hull: warm at the bow
  // (planet and star side), cool shade at the stern — plus the ring's
  // own cyan spill washing the hull sections beside it.
  g.save();
  hullPath();
  g.clip();
  const wash = g.createLinearGradient(175, 0, -175, 0);
  wash.addColorStop(0, 'rgba(255,176,102,0.30)');
  wash.addColorStop(0.42, 'rgba(255,176,102,0)');
  wash.addColorStop(0.75, 'rgba(16,32,72,0.06)');
  wash.addColorStop(1, 'rgba(16,32,72,0.32)');
  g.fillStyle = wash;
  g.fillRect(-180, -140, 360, 280);
  const spill = g.createLinearGradient(-95, 0, 30, 0);
  spill.addColorStop(0, 'rgba(110,150,210,0)');
  spill.addColorStop(0.5, 'rgba(110,150,210,0.12)');
  spill.addColorStop(1, 'rgba(110,150,210,0)');
  g.fillStyle = spill;
  g.fillRect(-95, -140, 125, 280);
  g.restore();
  // Hull tint patch: ONE soft cool zone only. Warm tones live in
  // the rim light, the bow light wash and the radiator panels —
  // never as broad tint patches across the hull (palette
  // discipline from the Step 2 review).
  g.save();
  hullPath();
  g.clip();
  for (const [cx, cy, rr, col] of [[-84, 42, 70, 'rgba(110,150,210,0.08)']]) {
    const pg = g.createRadialGradient(cx, cy, 4, cx, cy, rr);
    pg.addColorStop(0, col);
    pg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = pg;
    g.fillRect(cx - rr, cy - rr, rr * 2, rr * 2);
  }
  g.restore();
  // Greeble clusters: fixed machinery patches — small housings with
  // lit top edges, and a vent grille — seated on the flanks.
  const greebleBox = (x, y, w, h) => {
    g.fillStyle = '#2c3850';
    g.fillRect(x, y, w, h);
    g.fillStyle = 'rgba(200,220,250,0.5)';
    g.fillRect(x, y, w, 1.2);
    g.fillStyle = 'rgba(5,8,14,0.5)';
    g.fillRect(x, y + h - 1.2, w, 1.2);
  };
  greebleBox(-118, -44, 16, 9);
  greebleBox(-98, -38, 11, 7);
  greebleBox(-112, -28, 20, 6);
  greebleBox(66, 14, 15, 8);
  greebleBox(86, 20, 10, 6);
  g.fillStyle = 'rgba(5,8,14,0.55)';
  for (let i = 0; i < 4; i += 1) g.fillRect(100, 12 + i * 4, 14, 1.8);
  // Clustered plating: dense packs of small plates with jittered
  // seams — machinery cladding, not windows. Clipped to the hull.
  g.save();
  hullPath();
  g.clip();
  for (const [zx, zy, zw, zh, cols, rows] of [[-138, -60, 66, 36, 6, 3], [40, 4, 92, 34, 8, 3], [-120, 18, 54, 26, 5, 2], [96, -52, 44, 24, 4, 2]]) {
    const cw = zw / cols;
    const ch = zh / rows;
    for (let i = 0; i < cols; i += 1) {
      for (let j = 0; j < rows; j += 1) {
        if (rng() < 0.18) continue;
        const x = zx + i * cw + (rng() - 0.5) * 1.6;
        const y = zy + j * ch + (rng() - 0.5) * 1.6;
        g.fillStyle = rng() > 0.5 ? 'rgba(200,214,240,0.08)' : 'rgba(2,4,8,0.18)';
        g.fillRect(x, y, cw - 1.6, ch - 1.6);
        g.fillStyle = 'rgba(210,225,250,0.20)';
        g.fillRect(x, y, cw - 1.6, 0.9);
      }
    }
  }
  g.restore();
  // Pipe runs along the lit flank, in two segments that stop at the
  // ring zone: a conduit with a lit crown.
  for (const [u0, u1] of [[130, 38], [-34, -132]]) {
    for (const [off, col, w] of [[0, '#46587a', 5], [-2.2, 'rgba(205,225,255,0.4)', 1.6]]) {
      g.strokeStyle = col;
      g.lineWidth = w;
      g.beginPath();
      for (let u = u0; u >= u1; u -= 10) {
        const y = hullRadiusAt(Math.max(-150, Math.min(150, u))) * 0.62 + off;
        if (u === u0) g.moveTo(u, y);
        else g.lineTo(u, y);
      }
      g.stroke();
    }
  }
  // Spine light line and its shadow twin.
  for (const [f, col, w] of [[0.8, 'rgba(255,244,214,0.38)', 3], [-0.8, 'rgba(6,8,16,0.42)', 3.4]]) {
    g.strokeStyle = col;
    g.lineWidth = w;
    g.beginPath();
    for (let u = 146; u >= -138; u -= 12) {
      const y = hullRadiusAt(u) * f;
      if (u === 146) g.moveTo(u, y);
      else g.lineTo(u, y);
    }
    g.stroke();
  }
  // Rim light on the silhouette: warm above, cool below.
  g.lineWidth = 2.2;
  for (const [sgn, col] of [[-1, 'rgba(255,176,102,0.62)'], [1, 'rgba(140,190,255,0.18)']]) {
    g.strokeStyle = col;
    g.beginPath();
    for (let u = 166; u >= -150; u -= 14) {
      const y = sgn * (hullRadiusAt(Math.max(-150, Math.min(150, u))) + 0.5);
      if (u === 166) g.moveTo(u, y);
      else g.lineTo(u, y);
    }
    g.stroke();
  }
  // Wear streaks: fixed grime trails running sternward.
  g.strokeStyle = 'rgba(8,10,16,0.22)';
  for (const [u0, f, len0, w] of [[120, 0.42, 74, 2.6], [88, -0.48, 58, 2.2], [-52, 0.36, 66, 2.6], [-96, -0.3, 48, 2], [56, 0.68, 40, 1.8]]) {
    const len = len0 * (0.75 + rng() * 0.5);
    g.lineWidth = w;
    g.beginPath();
    for (let u = u0; u >= u0 - len; u -= 10) {
      const y = hullRadiusAt(Math.max(-150, Math.min(150, u))) * f;
      if (u === u0) g.moveTo(u, y);
      else g.lineTo(u, y);
    }
    g.stroke();
  }

  // -- Unifying shade wash, clipped to the hull and painted over
  // all the plating: one soft modelling gradient in the base
  // shade's own direction (deep above, light gathering below), so
  // the panels, slabs and clusters read as ONE metal mass with
  // detail inside it — not a quilt of separate patches. The ring's
  // near rim, the tower and the livery are painted after this and
  // stay crisp on top.
  g.save();
  hullPath();
  g.clip();
  const unify = g.createLinearGradient(0, -135, 0, 135);
  unify.addColorStop(0, 'rgba(2,4,8,0.16)');
  unify.addColorStop(0.5, 'rgba(2,4,8,0)');
  unify.addColorStop(1, 'rgba(190,205,235,0.08)');
  g.fillStyle = unify;
  g.fillRect(-180, -140, 360, 280);
  g.restore();

  // -- The ring's near rim over the stern hull's root, clipped to the
  // stern side of the ring's face plane.
  g.save();
  g.beginPath();
  g.rect(-420, -220, 396, 440);
  g.clip();
  for (const [rr, wd, col] of [[RING_R, 15, 'rgba(70,224,255,0.22)'], [RING_R, 7, '#19e8dc'], [86, 3, '#bffcff']]) {
    g.strokeStyle = col;
    g.lineWidth = wd;
    g.beginPath();
    g.ellipse(-24, 0, rr * 0.55, rr, 0, 0, Math.PI * 2);
    g.stroke();
  }
  g.restore();

  // -- Control tower behind the ring.
  const towerGrad = g.createLinearGradient(0, 60, 0, 135);
  towerGrad.addColorStop(0, '#141b2c');
  towerGrad.addColorStop(1, '#2a3852');
  g.fillStyle = towerGrad;
  g.beginPath();
  g.moveTo(-126, 60);
  g.lineTo(-80, 60);
  g.lineTo(-88, 112);
  g.lineTo(-118, 112);
  g.closePath();
  g.fill();
  g.fillStyle = '#5a6c8f';
  g.fillRect(-120, 110, 36, 6);
  g.fillStyle = 'rgba(70,20,10,0.85)';
  for (let wx = -114; wx <= -92; wx += 7) g.fillRect(wx, 94, 2.6, 7);
  g.fillStyle = '#2c3850';
  g.beginPath();
  g.arc(-102, 116, 9, Math.PI, 0);
  g.fill();
  g.strokeStyle = '#8fa4c8';
  g.lineWidth = 2.2;
  g.beginPath();
  g.moveTo(-102, 116);
  g.lineTo(-102, 142);
  g.stroke();

  // -- Livery on the bow's lit flank; registry stripes aft. The name
  // is painted TURNED (rotated 180° in this frame): the renderer
  // turns the whole ship by the game's axis (≈ −163°), so the
  // turned painting lands within ±17° of upright on screen at
  // either rotation sign — verified by the two-direction rotation
  // proof. In this module's own frame it reads upside down; that
  // is its working position, not a mirror (rotation cannot mirror).
  g.save();
  g.translate(84, 56);
  g.rotate(Math.PI - 0.07);
  g.font = 'bold 17px monospace';
  g.textAlign = 'center';
  g.fillStyle = 'rgba(10,16,28,0.35)';
  g.fillText('LC-47 · PETA', 1.2, 1.2);
  g.fillStyle = 'rgba(228,238,252,0.85)';
  g.fillText('LC-47 · PETA', 0, 0);
  g.restore();
  g.fillStyle = '#ffb14e';
  g.fillRect(-128, 63, 46, 5);
  g.fillStyle = 'rgba(232,240,252,0.9)';
  g.fillRect(-128, 70.5, 46, 2.4);

  // -- Stern face vents.
  g.fillStyle = 'rgba(5,7,13,0.75)';
  for (const v of [-38, -14, 10]) g.fillRect(-181, v, 3.2, 15);

  // -- The beam emitter's pylon and housing at EMITTER_LOCAL (its
  // bright core lives in the emissive layer).
  const pylonBase = hullRadiusAt(EMITTER_LOCAL.x) - 4;
  g.fillStyle = '#39496a';
  g.beginPath();
  g.moveTo(EMITTER_LOCAL.x - 5, pylonBase);
  g.lineTo(EMITTER_LOCAL.x + 5, pylonBase);
  g.lineTo(EMITTER_LOCAL.x + 2.4, EMITTER_LOCAL.y);
  g.lineTo(EMITTER_LOCAL.x - 2.4, EMITTER_LOCAL.y);
  g.closePath();
  g.fill();
  g.strokeStyle = '#39496a';
  g.lineWidth = 2.6;
  g.beginPath();
  g.moveTo(EMITTER_LOCAL.x - 11, EMITTER_LOCAL.y - 14);
  g.lineTo(EMITTER_LOCAL.x + 11, EMITTER_LOCAL.y - 14);
  g.stroke();
  g.fillStyle = '#2c3850';
  g.beginPath();
  g.arc(EMITTER_LOCAL.x, EMITTER_LOCAL.y, 9, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#8fa4c8';
  g.lineWidth = 2;
  g.stroke();

  // -- Engine bells: scorch halos, housings, lips, ribs, throats.
  // (The white-blue cores live in the emissive layer.)
  for (const bell of SHIP_BELLS) {
    const sg = g.createRadialGradient(-152, bell.v, 2, -152, bell.v, bell.r * 1.6);
    sg.addColorStop(0, 'rgba(10,6,4,0.4)');
    sg.addColorStop(1, 'rgba(10,6,4,0)');
    g.fillStyle = sg;
    g.beginPath();
    g.arc(-152, bell.v, bell.r * 1.6, 0, Math.PI * 2);
    g.fill();
  }
  for (const bell of SHIP_BELLS) {
    g.beginPath();
    g.ellipse(-152, bell.v, bell.r * 0.62, bell.r, 0, 0, Math.PI * 2);
    g.fillStyle = '#0c0e13';
    g.fill();
    g.strokeStyle = '#7d7a72';
    g.lineWidth = 2.6;
    g.stroke();
    g.strokeStyle = 'rgba(238,240,244,0.6)';
    g.lineWidth = 1.6;
    g.beginPath();
    g.ellipse(-152, bell.v, bell.r * 0.62, bell.r, 0, Math.PI * 1.08, Math.PI * 1.62);
    g.stroke();
    for (const [s, col, w] of [[0.84, '#4c4c46', 1.8], [0.7, '#33333c', 1.5]]) {
      g.strokeStyle = col;
      g.lineWidth = w;
      g.beginPath();
      g.ellipse(-152, bell.v, bell.r * 0.62 * s, bell.r * s, 0, 0, Math.PI * 2);
      g.stroke();
    }
    g.strokeStyle = 'rgba(3,4,8,0.9)';
    g.lineWidth = 3.2;
    g.beginPath();
    g.ellipse(-152, bell.v, bell.r * 0.5, bell.r * 0.8, 0, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = 'rgba(255,150,80,0.38)';
    g.lineWidth = 2;
    g.beginPath();
    g.ellipse(-152, bell.v, bell.r * 0.44, bell.r * 0.7, 0, 0, Math.PI * 2);
    g.stroke();
    // The recessed well the glowing core sits in: a near-black
    // filled throat, so the emissive core reads as light coming
    // from inside a dark housing, not a disc pasted on top.
    g.beginPath();
    g.ellipse(-152, bell.v, bell.r * 0.36, bell.r * 0.55, 0, 0, Math.PI * 2);
    g.fillStyle = '#02030a';
    g.fill();
  }
}

// The emissive layer: the bright cores that sit on top of everything
// — the ring's near-rim core, engine cores, the emitter's heart,
// lit windows, marker lights.
function paintShipEmissive(g) {
  // The ring's bright core on the near rim, clipped to the stern
  // side of the ring's face plane — the same occlusion the hull
  // pass uses, one step brighter, on top of everything.
  g.save();
  g.beginPath();
  g.rect(-420, -220, 396, 440);
  g.clip();
  for (const [rr, wd, col] of [[RING_R, 3.4, '#a5fff8'], [86, 1.8, '#ffffff']]) {
    g.strokeStyle = col;
    g.lineWidth = wd;
    g.beginPath();
    g.ellipse(-24, 0, rr * 0.55, rr, 0, 0, Math.PI * 2);
    g.stroke();
  }
  g.restore();
  for (const bell of SHIP_BELLS) {
    const core = g.createRadialGradient(-153, bell.v, 1, -152, bell.v, bell.r * 0.5);
    core.addColorStop(0, '#ffffff');
    core.addColorStop(0.45, '#d8ecff');
    core.addColorStop(1, 'rgba(80,140,255,0)');
    g.beginPath();
    g.ellipse(-152, bell.v, bell.r * 0.30, bell.r * 0.44, 0, 0, Math.PI * 2);
    g.fillStyle = core;
    g.fill();
  }
  const eg = g.createRadialGradient(EMITTER_LOCAL.x, EMITTER_LOCAL.y, 0.6, EMITTER_LOCAL.x, EMITTER_LOCAL.y, 6);
  eg.addColorStop(0, '#fff3c4');
  eg.addColorStop(1, '#ffb14e');
  g.fillStyle = eg;
  g.beginPath();
  g.arc(EMITTER_LOCAL.x, EMITTER_LOCAL.y, 6, 0, Math.PI * 2);
  g.fill();
  // Lit windows on the hull's camera face and the tower's band.
  g.fillStyle = 'rgba(255,217,160,0.95)';
  for (const [u, v] of [[95, 35], [120, 32], [-60, 40], [-100, 30], [55, 48]]) {
    g.fillRect(u, v, 4.4, 3);
  }
  g.fillRect(-116, 94, 28, 7);
  // Marker lights: ring extremes, stern face, antenna tip, nose dot.
  g.fillStyle = '#ffb14e';
  for (const v of [-RING_R, RING_R]) {
    g.beginPath();
    g.arc(-24, v, 3, 0, Math.PI * 2);
    g.fill();
  }
  for (const v of [-70, 70]) {
    g.beginPath();
    g.arc(-150, v, 2.6, 0, Math.PI * 2);
    g.fill();
  }
  g.beginPath();
  g.arc(162, 0, 3, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.arc(-102, 144, 2.4, 0, Math.PI * 2);
  g.fill();
}

// Bake the ship's three layers. Call once, cache the result, and
// composite per frame: rearGlow behind, hull, emissive on top.
// The returned layers are cropped to the union of their painted
// alpha (plus a small margin): the composite is pixel-identical,
// but the per-frame draws stop rasterizing large transparent
// margins. width/height/origin describe the cropped canvases.
export function createShipArt({ width = 1300, height = 920, seed = 47 } = {}) {
  const sx = width / LOGICAL_W;
  const sy = height / LOGICAL_H;
  const originX = LOGICAL_OX * sx;
  const originY = LOGICAL_OY * sy;
  const makeLayer = () => {
    let cv;
    if (typeof OffscreenCanvas !== 'undefined') cv = new OffscreenCanvas(width, height);
    else {
      cv = document.createElement('canvas');
      cv.width = width;
      cv.height = height;
    }
    const g = cv.getContext('2d');
    g.setTransform(sx, 0, 0, sy, originX, originY);
    return [cv, g];
  };
  const rng = mulberry32(seed >>> 0);
  const [rearGlowFull, rg] = makeLayer();
  paintRearGlow(rg);
  const [hullFull, hg] = makeLayer();
  paintShipHull(hg, rng);
  const [emissiveFull, eg] = makeLayer();
  paintShipEmissive(eg);
  // Union alpha bounds across the three layers.
  let bx0 = width, by0 = height, bx1 = -1, by1 = -1;
  for (const cv of [rearGlowFull, hullFull, emissiveFull]) {
    const data = cv.getContext('2d').getImageData(0, 0, width, height).data;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (data[(y * width + x) * 4 + 3] > 2) {
          if (x < bx0) bx0 = x;
          if (x > bx1) bx1 = x;
          if (y < by0) by0 = y;
          if (y > by1) by1 = y;
        }
      }
    }
  }
  const M = 8;
  bx0 = Math.max(0, bx0 - M);
  by0 = Math.max(0, by0 - M);
  bx1 = Math.min(width - 1, bx1 + M);
  by1 = Math.min(height - 1, by1 + M);
  const cw = bx1 - bx0 + 1;
  const ch = by1 - by0 + 1;
  const crop = (cv) => {
    let out;
    if (typeof OffscreenCanvas !== 'undefined') out = new OffscreenCanvas(cw, ch);
    else {
      out = document.createElement('canvas');
      out.width = cw;
      out.height = ch;
    }
    out.getContext('2d').drawImage(cv, bx0, by0, cw, ch, 0, 0, cw, ch);
    return out;
  };
  return {
    width: cw,
    height: ch,
    originX: originX - bx0,
    originY: originY - by0,
    rearGlow: crop(rearGlowFull),
    hull: crop(hullFull),
    emissive: crop(emissiveFull),
    engineCenter: { x: -24, y: 0, r: RING_R },
    thrusterPorts: SHIP_BELLS.map((b) => ({ x: -152, y: b.v, r: b.r })),
  };
}
