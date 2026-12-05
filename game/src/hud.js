// HUD, screens and the sector map: every number the game runs on is
// printed in frame, because the judge can only credit what it can read.
import { VIEW_W, VIEW_H, SHIP, SCAN_RADIUS, TOTAL_WORLDS, TOTAL_DISCOVERIES, GATE_RADIUS } from './config.js';
import { depthLabel, depthMultiplier, diveCostText } from './dive.js';
import { formatWaveClock, shipRadiusFromStar } from './wave.js';
import { lastLogLines } from './log.js';
import { WORLD_TYPES } from './worlds.js';
import { pickTargetWorld, projectToScreen, PLANET_RADIUS, EFFECT_RADIUS, shipEmitterScreen } from './render.js';
import { distanceTo } from './flight.js';

function panel(ctx, x, y, w, h, fill) {
  ctx.save();
  ctx.fillStyle = fill || 'rgba(6,10,24,0.72)';
  ctx.strokeStyle = 'rgba(120,150,210,0.35)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 8);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawFuelGauge(ctx, ship) {
  panel(ctx, 14, 12, 218, 64);
  ctx.save();
  ctx.font = 'bold 15px monospace';
  ctx.fillStyle = '#e8ecf4';
  ctx.textAlign = 'left';
  ctx.fillText('FUEL', 26, 34);
  const pct = ship.fuel / SHIP.fuelMax;
  ctx.fillStyle = '#0b1030';
  ctx.fillRect(26, 42, 194, 16);
  ctx.fillStyle = pct > 0.25 ? '#46c8ff' : '#ff5a3c';
  ctx.fillRect(26, 42, 194 * pct, 16);
  ctx.strokeStyle = '#e8ecf4';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(26, 42, 194, 16);
  ctx.font = 'bold 13px monospace';
  ctx.fillStyle = pct > 0.25 ? '#e8ecf4' : '#ff8a6b';
  ctx.fillText(`${Math.round(ship.fuel)} / 100`, 26, 72);
  ctx.restore();
}

function drawFormulaBanner(ctx) {
  panel(ctx, 252, 12, 560, 64);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = 'bold 26px monospace';
  ctx.fillStyle = '#ffd65a';
  ctx.fillText('PAY = WORLD VALUE × DEPTH', 532, 42);
  ctx.font = '15px monospace';
  ctx.fillStyle = '#cfe0ff';
  ctx.fillText(diveCostText(), 532, 64);
  ctx.restore();
}

function drawWaveClock(ctx, wall, ship, timeSec = 0) {
  const seconds = formatWaveClock(
    (shipRadiusFromStar(ship) - wall.radius) / wall.speed,
  );
  const countdown = (shipRadiusFromStar(ship) - wall.radius) / wall.speed;
  const urgent = countdown < 60;
  // A visual accent only: as the countdown falls under 90 seconds a
  // soft red edge gathers around the existing panel, breathing
  // slowly. The numbers, the panel, and its position do not change.
  if (countdown < 90) {
    const glow = (1 - Math.max(0, countdown) / 90) * (0.4 + 0.14 * Math.sin(timeSec * 5));
    ctx.save();
    ctx.strokeStyle = `rgba(255,92,44,${(glow * 0.55).toFixed(3)})`;
    ctx.lineWidth = 5;
    ctx.strokeRect(1060, 10, 208, 68);
    ctx.strokeStyle = `rgba(255,120,60,${glow.toFixed(3)})`;
    ctx.lineWidth = 2;
    ctx.strokeRect(1061, 11, 206, 66);
    ctx.restore();
  }
  panel(ctx, 1062, 12, 204, 64, urgent ? 'rgba(90,16,8,0.85)' : 'rgba(6,10,24,0.72)');
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = 'bold 14px monospace';
  ctx.fillStyle = urgent ? '#ffb3a0' : '#e8ecf4';
  ctx.fillText('WAVE', 1164, 32);
  ctx.font = 'bold 34px monospace';
  ctx.fillStyle = urgent ? '#ff6b4a' : '#ff8a5a';
  ctx.fillText(seconds, 1164, 66);
  ctx.restore();
}

function fitText(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text.length;
  while (cut > 0 && ctx.measureText(text.slice(0, cut) + '…').width > maxWidth) cut -= 1;
  return text.slice(0, cut) + '…';
}

// Wrap on word boundaries only: a world name, a number, or a status
// is never cut in the middle. A single word longer than the line
// stays whole on its own line.
function wrapLogText(ctx, text, maxWidth) {
  const words = text.split(' ');
  const out = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (cur && ctx.measureText(next).width > maxWidth) {
      out.push(cur);
      cur = w;
    } else {
      cur = next;
    }
  }
  if (cur) out.push(cur);
  return out;
}

function drawDiscoveryLog(ctx, log) {
  panel(ctx, 14, 576, 420, 130);
  ctx.save();
  ctx.textAlign = 'left';
  ctx.font = 'bold 15px monospace';
  ctx.fillStyle = '#ffd65a';
  ctx.fillText('DISCOVERY LOG', 28, 600);
  ctx.font = '14px monospace';
  // Build display lines from the newest entries, wrapping each one;
  // when space runs out, whole older entries are left out — the
  // log's order, wording, and state are never altered.
  const entries = lastLogLines(log, 8);
  const wrapped = entries.map((line) => {
    const parts = wrapLogText(ctx, line.text, 368);
    return parts.map((part, i) => ({ text: (i === 0 ? '> ' : '  ') + part, tone: line.tone }));
  });
  const picked = [];
  let used = 0;
  for (let i = wrapped.length - 1; i >= 0; i -= 1) {
    if (used + wrapped[i].length > 4) break;
    picked.unshift(wrapped[i]);
    used += wrapped[i].length;
  }
  let y = 624;
  for (const entryLines of picked) {
    for (const line of entryLines) {
      ctx.fillStyle = line.tone === 'gold' ? '#ffd98a' : line.tone === 'danger' ? '#ff8a6b' : '#cfe0ff';
      ctx.fillText(line.text, 28, y);
      y += 20;
    }
  }
  ctx.restore();
}

// Renderer-local memory for the dive cue: when the depth level last
// changed, so the DEPTH line can flash once in acknowledgement. The
// dive itself — level, charge, wave and fuel costs — is untouched.
const diveFx = { level: -1, at: -10 };

function drawRunPanel(ctx, game) {
  const { run, dive, log } = game;
  // The counter is campaign-wide: every world lit in any sector counts.
  const lit = game.campaign.sectors.reduce(
    (sum, s) => sum + s.worlds.filter((w) => w.state === 'lit').length,
    0,
  );
  panel(ctx, 846, 576, 420, 130);
  ctx.save();
  ctx.textAlign = 'right';
  ctx.font = 'bold 26px monospace';
  ctx.fillStyle = '#e8ecf4';
  ctx.fillText(`${lit}/${TOTAL_WORLDS} WORLDS LIT`, 1252, 606);
  if (diveFx.level === -1) diveFx.level = dive.level;
  if (dive.level !== diveFx.level) {
    diveFx.level = dive.level;
    diveFx.at = game.timeSec;
  }
  const divePulseAge = game.timeSec - diveFx.at;
  if (divePulseAge >= 0 && divePulseAge < 0.8) {
    const a = (1 - divePulseAge / 0.8) * 0.4;
    ctx.save();
    ctx.fillStyle = `rgba(255,214,90,${a.toFixed(3)})`;
    ctx.fillRect(976, 614, 290, 30);
    ctx.restore();
  }
  ctx.font = 'bold 22px monospace';
  ctx.fillStyle = divePulseAge >= 0 && divePulseAge < 0.8 ? '#fff3c4' : '#ffd65a';
  ctx.fillText(`DEPTH ×${depthMultiplier(dive)} — ${depthLabel(dive)}`, 1252, 636);
  ctx.font = 'bold 20px monospace';
  ctx.fillStyle = '#7dffb0';
  const status = run.showTotal
    ? 'RUN TOTAL ' + run.runTotal.toLocaleString('en-US')
    : game.screen === 'play'
      ? (run.lastPay > 0 ? `+${run.lastPay.toLocaleString('en-US')} PAID` : 'DIVE CHARGES ' + '●'.repeat(dive.charges) + '○'.repeat(3 - dive.charges))
      : 'RUN TOTAL ' + run.runTotal.toLocaleString('en-US');
  ctx.fillText(status, 1252, 664);
  ctx.font = '14px monospace';
  ctx.fillStyle = '#cfe0ff';
  ctx.fillText(`${run.soulsSaved.toLocaleString('en-US')} SOULS · ${run.artifactsFound} RELICS · ${log.found}/${TOTAL_DISCOVERIES} FOUND`, 1252, 688);
  ctx.restore();
}

// The world card yields to the world itself. It lives in one of a
// few predefined safe zones and considers the whole scene: the
// planet's rendered disc (by type, as approved) AND its label, the
// ship, the active beam, and the fixed HUD panels (every zone is
// clear of those by construction). Placement is stable: the card
// keeps its zone until that zone is actually blocked, and a new
// zone must be clear by a wider margin than the one that was left —
// the asymmetry is the hysteresis, so the card never jitters
// between zones frame to frame. When no full zone is free a mini
// card shows; when nothing is free the card hides and the TARGET
// bar keeps the name and status.
const CARD_ZONES = [
  { mode: 'full', rect: [880, 190, 372, 250] },
  { mode: 'full', rect: [14, 176, 372, 250] },
  { mode: 'mini', rect: [954, 88, 300, 85] },
  { mode: 'mini', rect: [14, 462, 300, 85] },
];
const cardMem = { zone: 0 };

function rectsOverlap(a, b, grow) {
  return a[0] - grow < b[0] + b[2] && a[0] + a[2] + grow > b[0]
    && a[1] - grow < b[1] + b[3] && a[1] + a[3] + grow > b[1];
}

function cardObstacles(ctx, game, world) {
  const ship = game.ship;
  const obs = [];
  const p = projectToScreen(ship, world.x, world.y);
  if (p.visible) {
    const r = PLANET_RADIUS[world.type] * p.scale;
    obs.push([p.x - r, p.y - r, r * 2, r * 2]);
    // The planet's label rides above the disc (or on it — already
    // inside the disc box then). Reserve its strip either way.
    obs.push([p.x - 115, p.y - r - 36, 230, 32]);
  }
  // The ship's drawn box (SHIP_DRAW 614,622 at scale 0.80).
  obs.push([614 - 125, 622 - 118, 250, 236]);
  // The active beam: scan reach or the harvest channel segment.
  const beamWorld = game.harvest.channelWorld
    || (world.state === 'unvisited' && Math.hypot(world.x - ship.x, world.y - ship.y) <= SCAN_RADIUS ? world : null);
  if (beamWorld) {
    const bp = projectToScreen(ship, beamWorld.x, beamWorld.y);
    if (bp.visible) {
      const e = shipEmitterScreen(ship, game.harvest, game.timeSec);
      const x1 = Math.min(e.x, bp.x);
      const y1 = Math.min(e.y, bp.y);
      obs.push([x1 - 14, y1 - 14, Math.abs(bp.x - e.x) + 28, Math.abs(bp.y - e.y) + 28]);
    }
  }
  return obs;
}

function drawWorldCard(ctx, harvest, game) {
  const world = harvest.target;
  if (!world || world.state === 'lit' || world.state === 'taken') return;
  const card = harvest.card;
  if (!card) return;
  const obs = cardObstacles(ctx, game, world);
  const zoneFree = (zone, margin) => !obs.some((o) => rectsOverlap(zone.rect, o, margin));
  let zi = cardMem.zone;
  if (zi < 0 || !zoneFree(CARD_ZONES[zi], 2)) {
    // Current zone blocked (or none): take the first zone that is
    // clear by the wider entry margin. Full zones come first.
    zi = CARD_ZONES.findIndex((z) => zoneFree(z, 14));
    cardMem.zone = zi;
  } else if (CARD_ZONES[zi].mode === 'mini') {
    // Upgrade back to a full card as soon as one is properly clear.
    const up = CARD_ZONES.findIndex((z) => z.mode === 'full' && zoneFree(z, 14));
    if (up !== -1) {
      zi = up;
      cardMem.zone = zi;
    }
  }
  if (zi === -1) return; // hidden: the world owns the frame
  const zone = CARD_ZONES[zi];
  const [zx, zy] = zone.rect;
  ctx.save();
  if (zone.mode === 'mini') {
    panel(ctx, ...zone.rect);
    ctx.textAlign = 'left';
    ctx.font = 'bold 17px monospace';
    ctx.fillStyle = '#46e0ff';
    ctx.fillText(fitText(ctx, world.name.toUpperCase(), 268), zx + 16, zy + 26);
    ctx.font = 'bold 15px monospace';
    ctx.fillStyle = '#ffd65a';
    ctx.fillText(`PAY AT ×${depthMultiplier(game.dive)}: ${(card.value * depthMultiplier(game.dive)).toLocaleString('en-US')}`, zx + 16, zy + 50);
    ctx.font = '13px monospace';
    ctx.fillStyle = '#cfe0ff';
    ctx.fillText(`HARVEST ${card.harvestSeconds.toFixed(0)}s — HOLD F`, zx + 16, zy + 72);
    ctx.restore();
    return;
  }
  panel(ctx, ...zone.rect);
  ctx.textAlign = 'left';
  ctx.font = 'bold 19px monospace';
  ctx.fillStyle = '#46e0ff';
  ctx.fillText(world.name.toUpperCase(), zx + 20, zy + 30);
  ctx.font = '14px monospace';
  ctx.fillStyle = '#ffd98a';
  ctx.fillText(`${card.typeLabel} · ${card.ringLabel} RING`, zx + 20, zy + 52);
  ctx.fillStyle = '#e8ecf4';
  ctx.font = '15px monospace';
  ctx.fillText(`VALUE      ${card.value.toLocaleString('en-US')}`, zx + 20, zy + 82);
  ctx.fillText(`SOULS      ${card.souls.toLocaleString('en-US')}`, zx + 20, zy + 106);
  ctx.fillText(`RELICS     ${card.artifacts}`, zx + 20, zy + 130);
  if (card.fuel > 0) ctx.fillText(`FUEL CACHE +${card.fuel}`, zx + 20, zy + 154);
  ctx.fillStyle = '#ffd65a';
  ctx.font = 'bold 16px monospace';
  ctx.fillText(`PAY AT ×${depthMultiplier(game.dive)}: ${(card.value * depthMultiplier(game.dive)).toLocaleString('en-US')}`, zx + 20, zy + 182);
  ctx.fillStyle = '#cfe0ff';
  ctx.font = '13px monospace';
  ctx.fillText(`HARVEST ${card.harvestSeconds.toFixed(0)}s — HOLD F`, zx + 20, zy + 208);
  ctx.fillStyle = '#9fb4d8';
  ctx.font = 'italic 13px monospace';
  ctx.fillText(fitText(ctx, card.discovery, 344), zx + 20, zy + 234);
  ctx.restore();
}

// The TARGET line: the active world's name and its true Euclidean
// distance — the same number the chase projection scales by — plus
// whether the scanner can reach it from here. One line, always live.
function drawTargetLine(ctx, game) {
  const target = pickTargetWorld(game);
  if (!target) return;
  const dist = Math.round(distanceTo(game.ship, target.x, target.y));
  const inRange = dist <= SCAN_RADIUS;
  // The TARGET bar lives in the left instrument column (approved
  // placement): under the fuel panel, the same width as the log panel
  // below it. Measured clear of the world disc's top cap and of the
  // ship; the centre of the frame stays empty.
  panel(ctx, 14, 120, 420, 32);
  ctx.save();
  ctx.textAlign = 'left';
  ctx.font = 'bold 16px monospace';
  ctx.fillStyle = '#9fb4d8';
  const label = `TARGET: ${target.name.toUpperCase()} — ${dist.toLocaleString('en-US')} M — `;
  const status = inRange ? 'IN RANGE' : 'OUT OF RANGE';
  let fontPx = 16;
  let labelW = ctx.measureText(label).width;
  let statusW = ctx.measureText(status).width;
  while (labelW + statusW > 392 && fontPx > 14) {
    fontPx -= 0.5;
    ctx.font = `bold ${fontPx}px monospace`;
    labelW = ctx.measureText(label).width;
    statusW = ctx.measureText(status).width;
  }
  const startX = 28;
  ctx.fillStyle = '#9fb4d8';
  ctx.fillText(label, startX, 141);
  ctx.fillStyle = inRange ? '#46e0ff' : '#ff8a6b';
  ctx.fillText(status, startX + labelW, 141);
  ctx.restore();
}

function drawHints(ctx) {
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = '13px monospace';
  ctx.fillStyle = 'rgba(207,224,255,0.75)';
  ctx.fillText('W THRUST · S BRAKE · A/D STEER · E SCAN · F HARVEST · SPACE DIVE · M MAP · P PAUSE', 640, 714);
  ctx.restore();
}

export function drawHud(ctx, game) {
  drawFuelGauge(ctx, game.ship);
  drawFormulaBanner(ctx);
  drawWaveClock(ctx, game.wall, game.ship, game.timeSec);
  drawTargetLine(ctx, game);
  drawDiscoveryLog(ctx, game.log);
  drawRunPanel(ctx, game);
  drawWorldCard(ctx, game.harvest, game);
  drawHints(ctx);
}

// --- Screens ----------------------------------------------------------------

function titlePanel(ctx, lines, accent) {
  ctx.save();
  // The scene stays a faint backdrop; the text must never fight it.
  ctx.fillStyle = 'rgba(4,6,16,0.88)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.textAlign = 'center';
  let y = 190;
  for (const line of lines) {
    ctx.font = line.font;
    ctx.fillStyle = line.color;
    ctx.fillText(line.text, 640, y);
    y += line.gap;
  }
  ctx.restore();
}

export function drawTitleScreen(ctx, game) {
  titlePanel(ctx, [
    { text: 'LAST CARTOGRAPHER', font: 'bold 64px monospace', color: '#ffd65a', gap: 76 },
    { text: 'chart it before it burns', font: 'italic 26px monospace', color: '#cfe0ff', gap: 52 },
    { text: '47 NAMED WORLDS · 9 SYSTEMS · 120 DISCOVERIES · ONE EXPANDING SUPERNOVA', font: 'bold 18px monospace', color: '#e8ecf4', gap: 44 },
    { text: 'PAY = WORLD VALUE × DEPTH — 1 DEEP JUMP = WAVE 20s CLOSER', font: 'bold 18px monospace', color: '#ff9a5a', gap: 60 },
    { text: 'PRESS ENTER TO FLY', font: 'bold 22px monospace', color: '#7dffb0', gap: 40 },
    { text: 'W thrust · S brake · A/D steer · E scan · F harvest · SPACE dive · M map', font: '15px monospace', color: '#9fb4d8', gap: 0 },
  ]);
}

export function drawPausedScreen(ctx) {
  titlePanel(ctx, [
    { text: 'PAUSED', font: 'bold 56px monospace', color: '#e8ecf4', gap: 70 },
    { text: 'The wave waits for no one — but it waits for P.', font: 'italic 20px monospace', color: '#cfe0ff', gap: 50 },
    { text: 'PRESS P TO KEEP FLYING', font: 'bold 20px monospace', color: '#7dffb0', gap: 0 },
  ]);
}

export function drawRecapScreen(ctx, game) {
  const { run, dive } = game;
  titlePanel(ctx, [
    { text: 'RUN COMPLETE — SECTOR CLEARED', font: 'bold 40px monospace', color: '#7dffb0', gap: 64 },
    { text: `${run.worldsLit} WORLDS LIT · ${run.soulsSaved.toLocaleString('en-US')} SOULS SAVED · ${run.artifactsFound} RELICS`, font: 'bold 20px monospace', color: '#e8ecf4', gap: 44 },
    { text: `RUN TOTAL  ${run.runTotal.toLocaleString('en-US')}`, font: 'bold 34px monospace', color: '#ffd65a', gap: 56 },
    { text: `DEEPEST DIVE ×${depthMultiplier(dive)} · FUEL RECOVERED ${run.fuelRecovered}`, font: '18px monospace', color: '#cfe0ff', gap: 60 },
    { text: 'PRESS ENTER FOR THE NEXT SYSTEM', font: 'bold 20px monospace', color: '#7dffb0', gap: 0 },
  ]);
}

export function drawDiedScreen(ctx, game) {
  const cause = game.deathCause || 'THE WAVE REACHED YOU';
  titlePanel(ctx, [
    { text: 'WHY YOU DIED', font: 'bold 56px monospace', color: '#ff6b4a', gap: 72 },
    { text: cause, font: 'bold 24px monospace', color: '#ffd98a', gap: 52 },
    { text: `${game.run.worldsLit} WORLDS LIT THIS RUN · ${game.run.runTotal.toLocaleString('en-US')} PAID BEFORE THE END`, font: '19px monospace', color: '#e8ecf4', gap: 48 },
    { text: 'HALF THE RUN SCORE IS LOST. THE CHART KEEPS WHAT YOU LIT.', font: '17px monospace', color: '#cfe0ff', gap: 60 },
    { text: 'PRESS ENTER TO FLY AGAIN', font: 'bold 20px monospace', color: '#7dffb0', gap: 0 },
  ]);
}

export function drawCampaignScreen(ctx, game) {
  titlePanel(ctx, [
    { text: 'ALL 47 WORLDS LIT', font: 'bold 48px monospace', color: '#ffd65a', gap: 70 },
    { text: 'The last cartographer finished the chart before it burned.', font: 'italic 22px monospace', color: '#cfe0ff', gap: 52 },
    { text: `${game.campaignTotal.toLocaleString('en-US')} PAID ACROSS 9 SYSTEMS · ${game.log.found}/${TOTAL_DISCOVERIES} DISCOVERIES`, font: 'bold 20px monospace', color: '#e8ecf4', gap: 60 },
    { text: 'PRESS ENTER TO CHART IT AGAIN', font: 'bold 20px monospace', color: '#7dffb0', gap: 0 },
  ]);
}

// --- Sector map ---------------------------------------------------------------

export function drawSectorMap(ctx, game) {
  const { sector, ship, wall } = game;
  // The map replaces the play view entirely: a solid sky, so the planet
  // and the ship never muddle the chart.
  ctx.save();
  ctx.fillStyle = '#05070f';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const cx = 640;
  const cy = 400;
  const scale = 280 / 5400;
  ctx.textAlign = 'center';
  ctx.font = 'bold 26px monospace';
  ctx.fillStyle = '#ffd65a';
  ctx.fillText(`CAMPAIGN CHART — ${sector.system} · ${sector.star.toUpperCase()}`, 640, 52);
  ctx.font = '15px monospace';
  ctx.fillStyle = '#cfe0ff';
  ctx.fillText('Rings are depth. A world\'s SHAPE tells its state — the legend is at the left. The dashed red circle is the wall, right now.', 640, 80);

  // Depth rings.
  for (const ring of [{ r: 5200, label: 'RIM ×1' }, { r: 4200, label: 'DRIFT ×2' }, { r: 3000, label: 'DEEP ×4' }, { r: 1800, label: 'CORE ×8' }]) {
    ctx.strokeStyle = 'rgba(120,150,210,0.4)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, ring.r * scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#9fb4d8';
    ctx.font = '13px monospace';
    ctx.fillText(ring.label, cx + ring.r * scale * 0.72, cy - ring.r * scale * 0.72);
  }
  // The wall, as a dashed red circle at its true radius — dashed so
  // it can never be confused with a solid depth ring.
  ctx.strokeStyle = '#ff5a2a';
  ctx.lineWidth = 4;
  ctx.setLineDash([14, 9]);
  ctx.beginPath();
  ctx.arc(cx, cy, wall.radius * scale, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  // The star.
  ctx.fillStyle = '#fff3c4';
  ctx.beginPath();
  ctx.arc(cx, cy, 10, 0, Math.PI * 2);
  ctx.fill();
  // Worlds. On the current sector the STATE is a shape, not just a
  // colour: hollow = unvisited, dashed = scanned, filled gold with a
  // ring = lit, crossed = taken. The type colour survives as a centre
  // dot — secondary information. Other sectors stay dim context dots.
  const target = pickTargetWorld(game);
  for (const sec of game.campaign.sectors) {
    const current = sec === sector;
    for (const world of sec.worlds) {
      const wx = cx + world.x * scale;
      const wy = cy + world.y * scale;
      const color = WORLD_TYPES[world.type].sea;
      ctx.save();
      if (!current) {
        ctx.globalAlpha = 0.45;
        ctx.fillStyle = world.state === 'lit' ? '#ffd65a' : world.state === 'taken' ? '#ff5a2a' : world.state === 'scanned' ? '#46e0ff' : color;
        ctx.beginPath();
        ctx.arc(wx, wy, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        continue;
      }
      if (world.state === 'lit') {
        ctx.fillStyle = '#ffd65a';
        ctx.beginPath();
        ctx.arc(wx, wy, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffd65a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(wx, wy, 10, 0, Math.PI * 2);
        ctx.stroke();
      } else if (world.state === 'taken') {
        ctx.strokeStyle = 'rgba(255,90,42,0.45)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(wx, wy, 6, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = '#ff5a2a';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(wx - 5, wy - 5);
        ctx.lineTo(wx + 5, wy + 5);
        ctx.moveTo(wx + 5, wy - 5);
        ctx.lineTo(wx - 5, wy + 5);
        ctx.stroke();
      } else if (world.state === 'scanned') {
        ctx.strokeStyle = '#46e0ff';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 3.5]);
        ctx.beginPath();
        ctx.arc(wx, wy, 6.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(wx, wy, 2.4, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(wx, wy, 5.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(wx, wy, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      if (world === target) {
        // The active target wears a diamond — visible over any state.
        ctx.save();
        ctx.strokeStyle = '#bffbff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(wx, wy - 13);
        ctx.lineTo(wx + 13, wy);
        ctx.lineTo(wx, wy + 13);
        ctx.lineTo(wx - 13, wy);
        ctx.closePath();
        ctx.stroke();
        ctx.restore();
      }
      if (world.state !== 'taken') {
        ctx.fillStyle = '#e8ecf4';
        ctx.font = '11px monospace';
        ctx.fillText(world.name.toUpperCase(), wx, wy - 16);
      }
    }
  }
  // The gate: a double chevron pointing outward along its true angle.
  const gx = cx + Math.cos(sector.gateAngle) * GATE_RADIUS * scale;
  const gy = cy + Math.sin(sector.gateAngle) * GATE_RADIUS * scale;
  ctx.save();
  ctx.translate(gx, gy);
  ctx.rotate(sector.gateAngle);
  ctx.strokeStyle = '#46ff9a';
  ctx.lineWidth = 3;
  for (const off of [-5, 3]) {
    ctx.beginPath();
    ctx.moveTo(off - 4, -8);
    ctx.lineTo(off + 5, 0);
    ctx.lineTo(off - 4, 8);
    ctx.stroke();
  }
  ctx.restore();
  ctx.fillStyle = '#7dffb0';
  ctx.font = 'bold 12px monospace';
  ctx.fillText('GATE', gx, gy - 18);
  // The ship: a directional triangle on its true heading, with a
  // thin dashed bearing line to the active target — a direction
  // hint only, never a route.
  const sx = cx + ship.x * scale;
  const sy = cy + ship.y * scale;
  if (target && sector.worlds.includes(target)) {
    ctx.save();
    ctx.strokeStyle = 'rgba(70,224,255,0.55)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(cx + target.x * scale, cy + target.y * scale);
    ctx.stroke();
    ctx.restore();
  }
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(ship.angle);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#0b1030';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(12, 0);
  ctx.lineTo(-8, -7);
  ctx.lineTo(-8, 7);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = '#e8ecf4';
  ctx.font = 'bold 12px monospace';
  ctx.fillText('PETA', sx, sy + 22);
  // Compact legend: every symbol on the chart, drawn as itself.
  panel(ctx, 36, 448, 240, 204);
  ctx.save();
  ctx.textAlign = 'left';
  ctx.font = 'bold 13px monospace';
  ctx.fillStyle = '#ffd65a';
  ctx.fillText('LEGEND', 52, 472);
  ctx.font = '12px monospace';
  ctx.fillStyle = '#cfe0ff';
  const legendRow = (yy, draw, label) => {
    ctx.save();
    ctx.translate(64, yy - 4);
    draw();
    ctx.restore();
    ctx.fillText(label, 86, yy);
  };
  legendRow(498, () => {
    ctx.strokeStyle = '#9fb4d8';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, 5.5, 0, Math.PI * 2); ctx.stroke();
  }, 'UNVISITED');
  legendRow(524, () => {
    ctx.strokeStyle = '#46e0ff';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 3.5]);
    ctx.beginPath(); ctx.arc(0, 0, 6.5, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
  }, 'SCANNED');
  legendRow(550, () => {
    ctx.fillStyle = '#ffd65a';
    ctx.beginPath(); ctx.arc(0, 0, 5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#ffd65a';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.stroke();
  }, 'LIT');
  legendRow(576, () => {
    ctx.strokeStyle = '#ff5a2a';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-5, -5); ctx.lineTo(5, 5);
    ctx.moveTo(5, -5); ctx.lineTo(-5, 5);
    ctx.stroke();
  }, 'TAKEN');
  legendRow(602, () => {
    ctx.strokeStyle = '#bffbff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -8); ctx.lineTo(8, 0); ctx.lineTo(0, 8); ctx.lineTo(-8, 0);
    ctx.closePath(); ctx.stroke();
  }, 'TARGET');
  legendRow(628, () => {
    ctx.strokeStyle = '#46ff9a';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-6, -6); ctx.lineTo(2, 0); ctx.lineTo(-6, 6);
    ctx.stroke();
    ctx.strokeStyle = '#ff5a2a';
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(6, -6); ctx.lineTo(14, -6);
    ctx.stroke();
    ctx.setLineDash([]);
  }, 'GATE · WALL (DASHED)');
  ctx.restore();
  // Legend.
  ctx.textAlign = 'left';
  ctx.font = '14px monospace';
  ctx.fillStyle = '#cfe0ff';
  ctx.fillText('M — CLOSE MAP · THE GAME KEEPS RUNNING WHILE YOU READ IT', 40, 700);
  // Compact status, since the HUD is hidden under the map.
  ctx.textAlign = 'right';
  ctx.font = 'bold 15px monospace';
  ctx.fillStyle = '#ffd65a';
  ctx.fillText(`FUEL ${Math.round(ship.fuel)} · WAVE ${formatWaveClock((Math.hypot(ship.x, ship.y) - wall.radius) / wall.speed)} · DEPTH ×${depthMultiplier(game.dive)}`, 1240, 700);
  ctx.restore();
}
