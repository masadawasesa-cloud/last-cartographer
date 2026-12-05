# QA Report — Ship Upgrade Sequence, Step 7 (5 Dec 2026)

Build under test: working tree of branch `feature/last-cartographer-ship-art`
(Steps 1–6 applied; nothing committed, pushed, or submitted).

## Step 6 closure confirmations

1. **Bake-once.** Nothing static is re-baked or re-generated in the
   frame loop:
   - Ship layers + glow sprite + ring-pulse sprite: lazy singleton in
     `drawShip` (render.js:2270) — `if (!shipArt) { createShipArt(...);
     makeGlowSprite(); makeRingPulseSprite(...) }`, first frame only.
   - Star tiles: painted once at module load (render.js:370,
     `paintStarTile`); per frame only offset draws of the tiles.
   - Nebula panoramas: `sectorNebula` cache (render.js:208–212), one
     paint per sector, at most 3 sectors held.
   - Wisp sprites: module scope (render.js:233). Planet sprites:
     `planetSprites` map, painted once per world (render.js:1384).
   - Debris sprites: painted once per item at creation.
2. **Additive caps (per element, no single global constant):**
   - Ring pulse: `globalAlpha = 0.15 + 0.05 * sin(...)` → hard max
     **0.20** (render.js:2300).
   - Trail motes: alpha ≤ **0.42** × thrust level (render.js:2263).
   - Plume outer gradient peak ≤ **0.85**, inner cone ≤ **0.50**,
     both scaled by the thrust level (render.js:2225, 2237).
   - Emissive layer: drawn at alpha 1; its ceiling is its baked
     pixel alphas (hot cores are white by design).
   - Measured outcome: white-clip (≥250,250,250) = **0.25%** of the
     ship region in a full-thrust frame, unchanged by Step 6.
3. **Wording correction accepted:** the Step 6 crop result is
   **near-identical** (144 of 1,196,000 px differ, max channel
   delta 1), not pixel-identical.

## Step 7 checklist

- **Before/after pairs** (same staging modes, 1280×720):
  `before.png` / `after.png` (calm), `before-thrust.png` /
  `after-thrust.png` (escape). Note: the Step 1 "before" already
  contains the 21:00 in-render bake pass (flagged at Step 1).
- **Rotations** (`qa-rotations.png`): the art composited at −163°,
  +163°, −90°, 0°. Label "LC-47 · PETA" reads upright (residual
  tilt ∓17°) and NOT mirrored at both ±163° — verified in native
  zooms. In-game the ship only ever renders at the −163° axis.
- **Thrust on/off:** escape frame shows 3 plumes from the exact
  ports + trail; calm/harvest frames show the settled idle state.
  Ramp measured at Step 4 closure: 95–99% of full at 0.2 s at both
  30 and 60 fps; release is the same exponential, no one-frame cut.
- **Flyby readability** (`qa-harvest.png`, `qa-scan.png`): HUD,
  world label, card, beam and wall all fully readable; the ship's
  glow does not cover the world or the HUD.
- **Panorama wrap seam, by eye** (`qa-seam-frame.png`): a frame was
  staged with the MID panorama join at screen x=800; the join
  region viewed at native resolution shows filaments flowing
  continuously across it — no line, no offset.

## Known issues, honestly

1. At rotation-proof zoom the bow flank reads warm-brown. Cause:
   the bow light wash (amber gradient, peak 0.30) over the slabs —
   that is directional light, not a tint patch (the warm tint
   patches were removed in Step 6). If a cooler bow is wanted, it
   is a one-value change.
2. Frame time on this VM is ~52 ms/frame under software rendering;
   sector-entry panorama painting still costs ~0.6–1.5 s once per
   sector (Prompt 9 finding F3). The device test remains the
   decider and is still outstanding.
3. The two far star layers no longer twinkle individually — they
   are baked at their mean twinkle brightness (deliberate trade;
   the near layer of 26 stars still twinkles).
4. The ring-pulse halo is clipped at the ship art's crop boundary;
   its alpha at that radius is below the visible threshold
   (measured: the crop changed the composite by ≤1 channel level
   on 144 px).
5. Nothing from Steps 1–7 is committed, pushed, or submitted. The
   working tree also still carries the 9 pre-sequence modified
   files backed up at Step 1.

All three test suites pass (sim, projection, environment).
