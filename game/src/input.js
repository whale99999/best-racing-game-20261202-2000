// input.js — keyboard + mouse state for the race.
// Arrows / WASD drive, P pauses, M mutes, R restarts, Enter starts.
// Also tracks the mouse so menu buttons are clickable.
export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.pressed = new Set(); // keys pressed since last poll (edge trigger)
    this.mouseX = 0;
    this.mouseY = 0;
    this.mouseClicked = false;
    this.canvas = canvas;

    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.key)) {
        e.preventDefault();
      }
      if (!e.repeat) this.pressed.add(e.key.toLowerCase());
      this.keys.add(e.key.toLowerCase());
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.key.toLowerCase());
    });
    canvas.addEventListener('mousemove', (e) => {
      const rect = canvas.getBoundingClientRect();
      this.mouseX = (e.clientX - rect.left) * (canvas.width / rect.width);
      this.mouseY = (e.clientY - rect.top) * (canvas.height / rect.height);
    });
    canvas.addEventListener('click', (e) => {
      const rect = canvas.getBoundingClientRect();
      this.mouseX = (e.clientX - rect.left) * (canvas.width / rect.width);
      this.mouseY = (e.clientY - rect.top) * (canvas.height / rect.height);
      this.mouseClicked = true;
    });
    window.addEventListener('blur', () => this.keys.clear());
  }

  down(key) {
    return this.keys.has(key.toLowerCase());
  }

  // True once, on the frame the key went down.
  wasPressed(key) {
    return this.pressed.has(key.toLowerCase());
  }

  endFrame() {
    this.pressed.clear();
    this.mouseClicked = false;
  }

  // Driving input for one frame: throttle -1..1, steer -1..1.
  drive() {
    let throttle = 0;
    if (this.down('arrowup') || this.down('w')) throttle += 1;
    if (this.down('arrowdown') || this.down('s')) throttle -= 1;
    let steer = 0;
    if (this.down('arrowleft') || this.down('a')) steer -= 1;
    if (this.down('arrowright') || this.down('d')) steer += 1;
    return { throttle, steer };
  }

  // Was the mouse clicked inside this rectangle (canvas coordinates)?
  clickedIn(x, y, w, h) {
    return (
      this.mouseClicked &&
      this.mouseX >= x &&
      this.mouseX <= x + w &&
      this.mouseY >= y &&
      this.mouseY <= y + h
    );
  }

  hoverIn(x, y, w, h) {
    return this.mouseX >= x && this.mouseX <= x + w && this.mouseY >= y && this.mouseY <= y + h;
  }
}
