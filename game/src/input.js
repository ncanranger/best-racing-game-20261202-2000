// Input: keyboard (arrows/WASD + Space boost, P pause, R restart, M mute,
// Enter confirm) plus mouse/touch clicks on the canvas (menus + car select).
// Actions are consumed once via takeActions(); held keys are read live.
export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_RESTART = 4;
export const ACTION_MUTE = 8;

export function createInput(canvas) {
  const keys = new Set();
  let actions = 0;
  let click = null; // {x, y} in canvas CSS pixels, consumed by the game
  let steerTouch = 0; // -1..1 while dragging on the canvas during a race
  let touchActive = false;
  let cycle = 0; // -1/1 when Left/Right is pressed once (car select)

  function keyDown(e) {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
    if (e.repeat) return;
    keys.add(e.key.length === 1 ? e.key.toLowerCase() : e.key);
    if (e.key === 'Enter' || e.key === ' ') actions |= ACTION_CONFIRM;
    if (e.key === 'ArrowLeft') cycle = -1;
    if (e.key === 'ArrowRight') cycle = 1;
    if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') actions |= ACTION_PAUSE;
    if (e.key === 'r' || e.key === 'R') actions |= ACTION_RESTART;
    if (e.key === 'm' || e.key === 'M') actions |= ACTION_MUTE;
  }
  function keyUp(e) {
    keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key);
  }
  function pointerPos(e) {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (canvas.width / r.width), y: (e.clientY - r.top) * (canvas.height / r.height) };
  }
  function pointerDown(e) {
    click = pointerPos(e);
    touchActive = true;
  }
  function pointerMove(e) {
    if (!touchActive) return;
    const p = pointerPos(e);
    // Drag left/right half of the screen to steer; touch is a fallback for
    // the keyboard-first game, not the primary control.
    steerTouch = Math.max(-1, Math.min(1, (p.x - canvas.width / 2) / (canvas.width / 2)));
  }
  function pointerUp() { touchActive = false; steerTouch = 0; }

  window.addEventListener('keydown', keyDown);
  window.addEventListener('keyup', keyUp);
  canvas.addEventListener('pointerdown', pointerDown);
  canvas.addEventListener('pointermove', pointerMove);
  window.addEventListener('pointerup', pointerUp);

  return {
    /** -1 (left) .. 1 (right) from keys, or the touch drag value. */
    steer() {
      const left = keys.has('ArrowLeft') || keys.has('a');
      const right = keys.has('ArrowRight') || keys.has('d');
      if (left && !right) return -1;
      if (right && !left) return 1;
      return steerTouch;
    },
    throttle() {
      if (keys.has('ArrowUp') || keys.has('w')) return 1;
      if (touchActive && steerTouch !== 0) return 0.6; // dragging also drives
      return 0;
    },
    brake() { return keys.has('ArrowDown') || keys.has('s'); },
    boost() { return keys.has('Shift') || keys.has(' ') || (touchActive && Math.abs(steerTouch) < 0.15); },
    takeActions() { const a = actions; actions = 0; return a; },
    takeClick() { const c = click; click = null; return c; },
    /** -1/1 when Left/Right was pressed once since the last call (car select). */
    takeCycle() { const c = cycle; cycle = 0; return c; },
    get anyKey() { return keys.size > 0; },
  };
}
