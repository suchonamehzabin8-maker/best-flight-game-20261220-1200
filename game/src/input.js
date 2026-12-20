// Aurora Freight — keyboard + mouse input.
// Held keys live in a Set the flight model polls each frame; one-shot
// actions (drop crate, flaps, pause…) are queued as events for main.js.
// Mouse steering is opt-in by holding the left button and dragging:
// horizontal drag banks, vertical drag pitches — gentle, for cruising.

export class Input {
  constructor(canvas, onFirstGesture) {
    this.keys = new Set();
    this.events = [];
    this.mouseSteer = { active: false, dx: 0, dy: 0 };
    this.clicks = [];
    let gestured = false;
    const gesture = () => { if (!gestured) { gestured = true; onFirstGesture(); } };

    window.addEventListener('keydown', (e) => {
      gesture();
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
      if (!e.repeat) {
        this.events.push(k === ' ' ? 'space' : k);
      }
      this.keys.add(k);
    });
    window.addEventListener('keyup', (e) => {
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      this.keys.delete(k);
    });
    window.addEventListener('blur', () => { this.keys.clear(); this.mouseSteer.active = false; });

    let lastX = 0, lastY = 0;
    canvas.addEventListener('pointerdown', (e) => {
      gesture();
      this.mouseSteer.active = true;
      lastX = e.clientX; lastY = e.clientY;
      this.clicks.push({ x: e.clientX, y: e.clientY });
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.mouseSteer.active) return;
      this.mouseSteer.dx += e.clientX - lastX;
      this.mouseSteer.dy += e.clientY - lastY;
      lastX = e.clientX; lastY = e.clientY;
    });
    window.addEventListener('pointerup', () => { this.mouseSteer.active = false; });
  }

  held(...names) { return names.some((n) => this.keys.has(n)); }

  /** Drain one-shot events (key names, lower-cased; space is 'space'). */
  takeEvents() { const e = this.events; this.events = []; return e; }
  takeClicks() { const c = this.clicks; this.clicks = []; return c; }

  /** Mouse-drag steering deltas since last frame, in pixels. */
  takeMouse() {
    const m = { dx: this.mouseSteer.dx, dy: this.mouseSteer.dy, active: this.mouseSteer.active };
    this.mouseSteer.dx = 0; this.mouseSteer.dy = 0;
    return m;
  }
}
