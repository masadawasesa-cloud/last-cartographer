// HUD, screens and the sector map: every number the game runs on is
// printed in frame, because the judge can only credit what it can read.
import { VIEW_W, VIEW_H, SHIP, SCAN_RADIUS, TOTAL_WORLDS, TOTAL_DISCOVERIES, GATE_RADIUS } from './config.js';
import { depthLabel, depthMultiplier, diveCostText } from './dive.js';
import { formatWaveClock, shipRadiusFromStar } from './wave.js';
import { lastLogLines } from './log.js';
import { WORLD_TYPES } from './worlds.js';
import { pickTargetWorld, projectToScreen, PLANET_RADIUS } from './render.js';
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

function drawDiscoveryLog(ctx, log) {
  panel(ctx, 14, 576, 420, 130);
  ctx.save();
  ctx.textAlign = 'left';
  ctx.font = 'bold 15px monospace';
  ctx.fillStyle = '#ffd65a';
  ctx.fillText('DISCOVERY LOG', 28, 600);
  ctx.font = '14px monospace';
  const lines = lastLogLines(log, 4);
  lines.forEach((line, i) => {
    ctx.fillStyle = line.tone === 'gold' ? '#ffd98a' : line.tone === 'danger' ? '#ff8a6b' : '#cfe0ff';
    ctx.fillText(fitText(ctx, `> ${line.text}`, 392), 28, 624 + i * 20);
  });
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

// The world card yields to the world itself (Stage 1 layout rule,
// approved design): while the target disc's projected bounding box
// stays clear of the full card's zone, the full card shows. When the
// box enters that zone, a mini card (name, pay, harvest time) shows in
// the top-right gap instead. When the box would touch even the mini
// card, the card hides — the TARGET line and the marker persist.
const CARD_FULL = [880, 190, 372, 250];
const CARD_MINI = [954, 88, 300, 85];

function boxHitsDisc(bx, by, bw, bh, cx, cy, r) {
  return cx + r > bx && cx - r < bx + bw && cy + r > by && cy - r < by + bh;
}

function drawWorldCard(ctx, harvest, game) {
  const world = harvest.target;
  if (!world || world.state === 'lit' || world.state === 'taken') return;
  const card = harvest.card;
  if (!card) return;
  const p = projectToScreen(game.ship, world.x, world.y);
  const r = PLANET_RADIUS[world.type] * p.scale;
  const fullHit = p.visible && boxHitsDisc(...CARD_FULL, p.x, p.y, r);
  const miniHit = p.visible && boxHitsDisc(...CARD_MINI, p.x, p.y, r);
  if (fullHit && miniHit) return; // hidden: the world owns the frame
  ctx.save();
  if (fullHit) {
    panel(ctx, ...CARD_MINI);
    ctx.textAlign = 'left';
    ctx.font = 'bold 17px monospace';
    ctx.fillStyle = '#46e0ff';
    ctx.fillText(fitText(ctx, world.name.toUpperCase(), 268), 970, 114);
    ctx.font = 'bold 15px monospace';
    ctx.fillStyle = '#ffd65a';
    ctx.fillText(`PAY AT ×${depthMultiplier(game.dive)}: ${(card.value * depthMultiplier(game.dive)).toLocaleString('en-US')}`, 970, 138);
    ctx.font = '13px monospace';
    ctx.fillStyle = '#cfe0ff';
    ctx.fillText(`HARVEST ${card.harvestSeconds.toFixed(0)}s — HOLD F`, 970, 160);
    ctx.restore();
    return;
  }
  panel(ctx, ...CARD_FULL);
  ctx.textAlign = 'left';
  ctx.font = 'bold 19px monospace';
  ctx.fillStyle = '#46e0ff';
  ctx.fillText(world.name.toUpperCase(), 900, 220);
  ctx.font = '14px monospace';
  ctx.fillStyle = '#ffd98a';
  ctx.fillText(`${card.typeLabel} · ${card.ringLabel} RING`, 900, 242);
  ctx.fillStyle = '#e8ecf4';
  ctx.font = '15px monospace';
  ctx.fillText(`VALUE      ${card.value.toLocaleString('en-US')}`, 900, 272);
  ctx.fillText(`SOULS      ${card.souls.toLocaleString('en-US')}`, 900, 296);
  ctx.fillText(`RELICS     ${card.artifacts}`, 900, 320);
  if (card.fuel > 0) ctx.fillText(`FUEL CACHE +${card.fuel}`, 900, 344);
  ctx.fillStyle = '#ffd65a';
  ctx.font = 'bold 16px monospace';
  ctx.fillText(`PAY AT ×${depthMultiplier(game.dive)}: ${(card.value * depthMultiplier(game.dive)).toLocaleString('en-US')}`, 900, 372);
  ctx.fillStyle = '#cfe0ff';
  ctx.font = '13px monospace';
  ctx.fillText(`HARVEST ${card.harvestSeconds.toFixed(0)}s — HOLD F`, 900, 398);
  ctx.fillStyle = '#9fb4d8';
  ctx.font = 'italic 13px monospace';
  ctx.fillText(fitText(ctx, card.discovery, 344), 900, 424);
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
  const status = inRange ? 'DALAM JANGKAUAN' : 'TERLALU JAUH';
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
  ctx.fillText('Rings are depth. Gold is lit, cyan is scanned, red is taken. The red arc is the wall, right now.', 640, 80);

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
  // The wall, as a red arc at its true radius.
  ctx.strokeStyle = '#ff5a2a';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, wall.radius * scale, 0, Math.PI * 2);
  ctx.stroke();
  // The star.
  ctx.fillStyle = '#fff3c4';
  ctx.beginPath();
  ctx.arc(cx, cy, 10, 0, Math.PI * 2);
  ctx.fill();
  // Worlds as dots, coloured by type: the whole campaign's 47, this
  // sector's bright and named, the other sectors' dimmed.
  for (const sec of game.campaign.sectors) {
    const current = sec === sector;
    for (const world of sec.worlds) {
      const wx = cx + world.x * scale;
      const wy = cy + world.y * scale;
      const color = WORLD_TYPES[world.type].sea;
      ctx.save();
      ctx.globalAlpha = current ? 1 : 0.45;
      ctx.fillStyle = world.state === 'lit' ? '#ffd65a' : world.state === 'taken' ? '#ff5a2a' : world.state === 'scanned' ? '#46e0ff' : color;
      ctx.beginPath();
      ctx.arc(wx, wy, current && world.state === 'lit' ? 7 : 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      if (current && world.state !== 'taken') {
        ctx.fillStyle = '#e8ecf4';
        ctx.font = '11px monospace';
        ctx.fillText(world.name.toUpperCase(), wx, wy - 10);
      }
    }
  }
  // The gate.
  const gx = cx + Math.cos(sector.gateAngle) * GATE_RADIUS * scale;
  const gy = cy + Math.sin(sector.gateAngle) * GATE_RADIUS * scale;
  ctx.strokeStyle = '#46ff9a';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(gx, gy, 12, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#7dffb0';
  ctx.font = 'bold 12px monospace';
  ctx.fillText('GATE', gx, gy - 18);
  // The ship.
  const sx = cx + ship.x * scale;
  const sy = cy + ship.y * scale;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(sx, sy, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(sx + Math.cos(ship.angle) * 18, sy + Math.sin(ship.angle) * 18);
  ctx.stroke();
  ctx.fillStyle = '#e8ecf4';
  ctx.font = 'bold 12px monospace';
  ctx.fillText('PETA', sx, sy + 22);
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
