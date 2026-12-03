// MONSOON GP — input: keyboard + mouse, held keys and edge presses.
// The game reads a plain { up, down, left, right, drift, boost } object
// every step; menu keys (Enter, P, M, R, Esc, B, E, Q, H) are edge
// presses the main loop consumes once.
// SPDX-License-Identifier: MIT

const KEYMAP = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
  Space: 'drift',
  ShiftLeft: 'boost', ShiftRight: 'boost',
};

/** Fresh input state (no listeners yet — call attachInput to wire it). */
export function createInput() {
  return {
    held: new Set(),      // logical keys currently held
    pressed: new Set(),   // logical keys pressed since last consume
    mouseBoost: false,    // mouse button held = boost
    attached: false,
  };
}

/** Wire window listeners; safe to call once. */
export function attachInput(input, onFirstGesture) {
  if (input.attached || typeof window === 'undefined') return;
  input.attached = true;
  let gestured = false;
  const gesture = () => {
    if (!gestured) { gestured = true; if (onFirstGesture) onFirstGesture(); }
  };
  window.addEventListener('keydown', (ev) => {
    gesture();
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(ev.code)) ev.preventDefault();
    const logical = KEYMAP[ev.code];
    if (logical) input.held.add(logical);
    input.pressed.add(ev.code);
    // Also record the logical name so the loop can consume either form.
    if (logical) input.pressed.add('key:' + logical);
  });
  window.addEventListener('keyup', (ev) => {
    const logical = KEYMAP[ev.code];
    if (logical) input.held.delete(logical);
  });
  window.addEventListener('mousedown', (ev) => {
    gesture();
    if (ev.button === 0) input.mouseBoost = true;
  });
  window.addEventListener('mouseup', (ev) => {
    if (ev.button === 0) input.mouseBoost = false;
  });
  window.addEventListener('blur', () => {
    input.held.clear();
    input.mouseBoost = false;
  });
}

/** The driving input for one step: held keys + mouse boost. */
export function readInput(input) {
  return {
    up: input.held.has('up'),
    down: input.held.has('down'),
    left: input.held.has('left'),
    right: input.held.has('right'),
    drift: input.held.has('drift'),
    boost: input.held.has('boost') || input.mouseBoost,
  };
}

/** True once if `code` (a KeyboardEvent.code) was pressed since last call. */
export function consumePressed(input, code) {
  if (input.pressed.has(code)) {
    input.pressed.delete(code);
    return true;
  }
  return false;
}

/** Drop all pending edge presses (used when changing screens). */
export function clearPressed(input) {
  input.pressed.clear();
}
