// Synthesised sound for LAST CARTOGRAPHER: every tone is built by WebAudio
// at run time, so the game ships no audio files and makes no requests.
// Honest limit: no human ever listened to these tones during development —
// they are reported as unheard, never as "tested by ear".
let audioCtx = null;
let engineOsc = null;
let engineGain = null;

function ensureAudio() {
  if (typeof window === 'undefined') return null;
  if (audioCtx) return audioCtx;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    audioCtx = new Ctx();
    engineOsc = audioCtx.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc.frequency.value = 52;
    engineGain = audioCtx.createGain();
    engineGain.gain.value = 0;
    const filter = audioCtx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 320;
    engineOsc.connect(filter);
    filter.connect(engineGain);
    engineGain.connect(audioCtx.destination);
    engineOsc.start();
  } catch {
    audioCtx = null;
  }
  return audioCtx;
}

export function unlockAudio() {
  const ctx = ensureAudio();
  if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
}

function tone(freq, dur, type, vol, slideTo) {
  const ctx = ensureAudio();
  if (!ctx) return;
  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + dur);
    gain.gain.setValueAtTime(vol || 0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + dur);
  } catch {
    // Sound never blocks the game.
  }
}

// Engine hum follows the throttle: louder and higher while thrusting.
export function setEngineHum(thrusting, speedNorm) {
  const ctx = ensureAudio();
  if (!ctx || !engineGain) return;
  try {
    const target = thrusting ? 0.05 + 0.05 * speedNorm : 0.015;
    engineGain.gain.setTargetAtTime(target, ctx.currentTime, 0.1);
    engineOsc.frequency.setTargetAtTime(52 + speedNorm * 46, ctx.currentTime, 0.15);
  } catch {
    // Sound never blocks the game.
  }
}

export function playScanPing() {
  tone(880, 0.5, 'sine', 0.1, 1320);
  setTimeout(() => tone(1320, 0.4, 'sine', 0.08), 90);
}

export function playHarvestTone(depthMult) {
  // The note climbs with the depth multiplier: x8 sounds like x8.
  const base = 220 * depthMult;
  tone(base, 0.35, 'triangle', 0.12, base * 1.5);
}

export function playDiveChord() {
  tone(110, 0.9, 'sawtooth', 0.1, 55);
  tone(165, 0.9, 'triangle', 0.09, 82);
  tone(220, 0.9, 'sine', 0.08, 110);
}

export function playWorldTaken() {
  tone(98, 1.4, 'sawtooth', 0.12, 40);
}

export function playEscapeFanfare() {
  [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.5, 'triangle', 0.11), i * 110));
}

export function playDeathSting() {
  tone(220, 1.6, 'sawtooth', 0.14, 38);
}
