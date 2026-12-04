// Browser bootstrap for LAST CARTOGRAPHER: canvas, fixed-step loop, input,
// and the ?shot= staging mode the screenshots are rendered from. The game
// itself lives in main.js and knows nothing about the DOM.
import { STEP, VIEW_W, VIEW_H } from './config.js';
import { createGame, stepGame } from './main.js';
import { renderFrame } from './render.js';
import { drawHud, drawTitleScreen, drawPausedScreen, drawRecapScreen, drawDiedScreen, drawCampaignScreen, drawSectorMap } from './hud.js';
import { createInput, attachInput, readFlightKeys, takePress } from './input.js';
import { unlockAudio } from './audio.js';
import { createShotGame } from './shots.js';

export function startLastCartographer(canvas) {
  const ctx = canvas.getContext('2d');
  const params = new URLSearchParams(window.location.search);
  const shotName = params.get('shot');
  const game = shotName ? createShotGame(shotName) : createGame(7);
  const input = createInput();
  attachInput(input, window);
  canvas.addEventListener('pointerdown', () => unlockAudio());
  window.addEventListener('keydown', () => unlockAudio(), { once: true });

  // Touch controls: on touch devices (and never in screenshot mode) the
  // on-screen buttons write into the same held/pressed sets the keyboard
  // uses, so the game logic cannot tell the two apart.
  const touchCapable = navigator.maxTouchPoints > 0 || 'ontouchstart' in window;
  if (!shotName && touchCapable) {
    document.body.classList.add('touch');
    for (const btn of document.querySelectorAll('[data-code]')) {
      const code = btn.getAttribute('data-code');
      const release = () => {
        input.held.delete(code);
        btn.classList.remove('on');
      };
      btn.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        unlockAudio();
        input.held.add(code);
        input.pressed.add(code);
        btn.classList.add('on');
        try { btn.setPointerCapture(event.pointerId); } catch { /* older engines */ }
      });
      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointercancel', release);
      btn.addEventListener('contextmenu', (event) => event.preventDefault());
    }
  }

  // The state the driver reads: screen, lit worlds, depth, wave, fuel.
  window.__lastCartographer = { game, shot: shotName || null };

  let last = performance.now();
  let acc = 0;
  let timeSec = 0;
  let frames = 0;

  function readInput() {
    const keys = readFlightKeys(input);
    const out = {
      keys,
      scan: takePress(input, 'KeyE'),
      dive: takePress(input, 'Space'),
      map: takePress(input, 'KeyM'),
      pause: takePress(input, 'KeyP'),
      confirm: takePress(input, 'Enter'),
    };
    return out;
  }

  function draw() {
    ctx.clearRect(0, 0, VIEW_W, VIEW_H);
    renderFrame(ctx, game, STEP, timeSec);
    if (game.screen === 'title') drawTitleScreen(ctx, game);
    else if (game.screen === 'paused') { drawHud(ctx, game); drawPausedScreen(ctx); }
    else if (game.screen === 'recap') drawRecapScreen(ctx, game);
    else if (game.screen === 'died') drawDiedScreen(ctx, game);
    else if (game.screen === 'campaign') drawCampaignScreen(ctx, game);
    else if (game.screen === 'map') { drawSectorMap(ctx, game); }
    else drawHud(ctx, game);
  }

  function frame(now) {
    const elapsed = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (shotName) {
      // Staged frame: the sim does not advance; only the sky breathes.
      timeSec += elapsed;
      frames += 1;
      draw();
      if (frames === 3) document.title = 'LC-SHOT-READY';
      requestAnimationFrame(frame);
      return;
    }
    acc += elapsed;
    while (acc >= STEP) {
      stepGame(game, readInput(), STEP);
      acc -= STEP;
      timeSec += STEP;
    }
    // No clearPresses here: a press that lands in a frame with no step
    // must survive to the next step's readInput. takePress already consumes
    // every press the step reads, so nothing goes stale.
    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return game;
}
