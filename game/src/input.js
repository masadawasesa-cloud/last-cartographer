// Keyboard input for LAST CARTOGRAPHER: held keys for flight, edge
// presses for one-shot actions. The game never reads the mouse except on
// menu buttons, and every game key is named where the HUD prints it.
const GAME_KEYS = [
  'KeyW', 'KeyA', 'KeyS', 'KeyD',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'KeyE', 'KeyF', 'Space', 'KeyM', 'KeyP', 'Enter',
];

export function createInput() {
  return {
    held: new Set(),
    pressed: new Set(), // edge presses, cleared once per step
  };
}

export function attachInput(input, target) {
  target.addEventListener('keydown', (event) => {
    if (GAME_KEYS.includes(event.code)) event.preventDefault();
    if (!event.repeat) input.pressed.add(event.code);
    input.held.add(event.code);
  });
  target.addEventListener('keyup', (event) => {
    input.held.delete(event.code);
  });
  target.addEventListener('blur', () => {
    input.held.clear();
  });
}

export function readFlightKeys(input) {
  const held = input.held;
  return {
    thrust: held.has('KeyW') || held.has('ArrowUp'),
    brake: held.has('KeyS') || held.has('ArrowDown'),
    left: held.has('KeyA') || held.has('ArrowLeft'),
    right: held.has('KeyD') || held.has('ArrowRight'),
    harvest: held.has('KeyF'),
  };
}

// One-shot actions, consumed by the step that reads them.
export function takePress(input, code) {
  if (input.pressed.has(code)) {
    input.pressed.delete(code);
    return true;
  }
  return false;
}

export function clearPresses(input) {
  input.pressed.clear();
}
