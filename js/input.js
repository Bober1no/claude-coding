/* ============================================================
   input.js — Keyboard / pointer input manager.
   Tracks held keys, edge-triggered presses, and exposes a clean
   action API consumed by the vehicle controller & game loop.
   ============================================================ */

class InputManager {
  constructor() {
    this.keys = {};        // currently held
    this.pressed = {};     // edge-triggered this frame
    this._handlers = {};   // one-shot action callbacks
    this.enabled = false;
  }

  attach() {
    window.addEventListener("keydown", (e) => this._onKey(e, true));
    window.addEventListener("keyup", (e) => this._onKey(e, false));
    // Prevent page scrolling while playing.
    window.addEventListener("keydown", (e) => {
      if (this.enabled && ["ArrowUp","ArrowDown","ArrowLeft","ArrowRight"," "].includes(e.key)) e.preventDefault();
    }, { passive: false });
  }

  _onKey(e, down) {
    const k = e.key.toLowerCase();
    if (down && !this.keys[k]) this.pressed[k] = true;
    this.keys[k] = down;
    if (down && this._handlers[k]) this._handlers[k]();
  }

  // Register a one-shot key handler (fires regardless of `enabled`).
  on(key, fn) { this._handlers[key.toLowerCase()] = fn; }

  // Held helpers (normalised across WASD + arrows).
  get forward()  { return this.keys["w"] || this.keys["arrowup"]; }
  get back()     { return this.keys["s"] || this.keys["arrowdown"]; }
  get left()     { return this.keys["a"] || this.keys["arrowleft"]; }
  get right()    { return this.keys["d"] || this.keys["arrowright"]; }
  get boost()    { return this.keys["shift"]; }
  get drift()    { return this.keys[" "]; }   // handbrake-style drift
  get fire1()    { return this.keys["j"] || this.keys["control"] || this.mouseDown; }
  get fire2()    { return this.keys["k"] || this.keys["f"]; }
  get shieldKey(){ return this.keys["l"] || this.keys["e"]; }

  // Was a key pressed this frame? (consume on read)
  wasPressed(key) {
    const k = key.toLowerCase();
    if (this.pressed[k]) { this.pressed[k] = false; return true; }
    return false;
  }

  // Call at end of each frame to clear edge state.
  endFrame() { this.pressed = {}; }
}

export const Input = new InputManager();
