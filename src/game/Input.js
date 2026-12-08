// Keyboard + gamepad + touch joystick input. Actions are edge-triggered and
// consumed by the game once per frame.
export class Input {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.down = new Set();
    this.pressed = new Set();
    this.released = new Set();
    this.move = { x: 0, z: 0 };
    this.sprint = false;
    this.gamepadIndex = null;
    this.joystick = { active: false, x: 0, z: 0, pointerId: null };
    this.touchMode = false;
    this.enabled = true;
    this.isTouchDevice = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
    this.handlers = {};
    this._bindKeyboard();
    this._bindGamepad();
    this._bindTouch();
    this._bindButtons();
  }

  on(action, fn) {
    (this.handlers[action] ||= []).push(fn);
  }

  emit(action) {
    for (const fn of this.handlers[action] || []) fn();
  }

  _bindKeyboard() {
    const moveMap = {
      KeyW: 'up', ArrowUp: 'up',
      KeyS: 'down', ArrowDown: 'down',
      KeyA: 'left', ArrowLeft: 'left',
      KeyD: 'right', ArrowRight: 'right',
    };
    const map = {
      Space: 'shoot',
      KeyE: 'pass',
      KeyQ: 'steal',
      KeyF: 'block',
      ShiftLeft: 'sprint',
      ShiftRight: 'sprint',
      Tab: 'switch',
      KeyR: 'screen',
      KeyC: 'camera',
      Escape: 'pause',
      KeyM: 'mute',
      KeyP: 'pause',
      KeyH: 'help',
    };
    window.addEventListener('keydown', (e) => {
      if (!this.enabled) return;
      if (e.code === 'Space' || e.code === 'Tab') e.preventDefault();
      if (e.repeat) return;
      const action = map[e.code] || moveMap[e.code];
      if (!action) return;
      if (!this.down.has(action)) {
        this.down.add(action);
        this.pressed.add(action);
        this.emit(action);
      }
    });
    window.addEventListener('keyup', (e) => {
      const action = map[e.code] || moveMap[e.code];
      if (!action) return;
      if (this.down.has(action)) {
        this.down.delete(action);
        this.released.add(action);
      }
    });
    window.addEventListener('blur', () => {
      this.down.clear();
      this.joystick.active = false;
      this.joystick.x = 0;
      this.joystick.z = 0;
    });
  }

  _bindGamepad() {
    window.addEventListener('gamepadconnected', (e) => {
      this.gamepadIndex = e.gamepad.index;
    });
    window.addEventListener('gamepaddisconnected', () => {
      this.gamepadIndex = null;
    });
  }

  _bindTouch() {
    const zone = document.getElementById('joystick-zone');
    const knob = document.getElementById('joystick-knob');
    if (!zone || !knob) return;
    const rectOf = () => zone.getBoundingClientRect();
    const setFromEvent = (e) => {
      const rect = rectOf();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      let dx = e.clientX - cx;
      let dy = e.clientY - cy;
      const max = rect.width * 0.38;
      const len = Math.hypot(dx, dy);
      if (len > max) {
        dx = (dx / len) * max;
        dy = (dy / len) * max;
      }
      this.joystick.x = dx / max;
      this.joystick.z = dy / max;
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
    };
    zone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.touchMode = true;
      this.joystick.active = true;
      this.joystick.pointerId = e.pointerId;
      zone.setPointerCapture(e.pointerId);
      setFromEvent(e);
    });
    zone.addEventListener('pointermove', (e) => {
      if (!this.joystick.active || e.pointerId !== this.joystick.pointerId) return;
      setFromEvent(e);
    });
    const end = (e) => {
      if (e.pointerId !== this.joystick.pointerId) return;
      this.joystick.active = false;
      this.joystick.x = 0;
      this.joystick.z = 0;
      this.joystick.pointerId = null;
      knob.style.transform = 'translate(0px, 0px)';
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
  }

  _bindButtons() {
    const buttons = document.querySelectorAll('[data-action]');
    for (const btn of buttons) {
      const action = btn.dataset.action;
      const press = (e) => {
        e.preventDefault();
        this.touchMode = true;
        this.pressAction(action);
        btn.classList.add('is-down');
      };
      const release = (e) => {
        e.preventDefault();
        this.releaseAction(action);
        btn.classList.remove('is-down');
      };
      btn.addEventListener('pointerdown', press);
      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointercancel', release);
      btn.addEventListener('pointerleave', release);
    }
  }

  pressAction(action) {
    if (!this.down.has(action)) {
      this.down.add(action);
      this.pressed.add(action);
      this.emit(action);
    }
  }

  releaseAction(action) {
    if (this.down.has(action)) {
      this.down.delete(action);
      this.released.add(action);
    }
  }

  consume(action) {
    if (this.pressed.has(action)) {
      this.pressed.delete(action);
      return true;
    }
    return false;
  }

  wasReleased(action) {
    if (this.released.has(action)) {
      this.released.delete(action);
      return true;
    }
    return false;
  }

  isDown(action) {
    return this.down.has(action);
  }

  update(dt) {
    if (!this.enabled) {
      this.move.x = 0;
      this.move.z = 0;
      this.sprint = false;
      return;
    }
    // keyboard
    let kx = 0;
    let kz = 0;
    if (this.down.has('left') || this.down.has('KeyA')) kx -= 1;
    if (this.down.has('right') || this.down.has('KeyD')) kx += 1;
    if (this.down.has('up') || this.down.has('KeyW')) kz -= 1;
    if (this.down.has('down') || this.down.has('KeyS')) kz += 1;
    if (this.down.has('a')) kx -= 1;
    if (this.down.has('d')) kx += 1;
    if (this.down.has('w')) kz -= 1;
    if (this.down.has('s')) kz += 1;

    // gamepad
    let gx = 0;
    let gz = 0;
    let gpSprint = false;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads && pads[this.gamepadIndex ?? 0];
    if (pad) {
      this.gamepadIndex = pad.index;
      const axisX = pad.axes[0] ?? 0;
      const axisY = pad.axes[1] ?? 0;
      if (Math.hypot(axisX, axisY) > 0.18) {
        gx = axisX;
        gz = axisY;
      }
      const padMap = { 0: 'shoot', 1: 'pass', 2: 'steal', 3: 'switch', 9: 'pause' };
      if (!this._padButtons) this._padButtons = [];
      for (const [idx, action] of Object.entries(padMap)) {
        const nowDown = !!pad.buttons[idx]?.pressed;
        const wasDown = this._padButtons[idx];
        if (nowDown && !wasDown) this.pressAction(action);
        if (!nowDown && wasDown) this.releaseAction(action);
        this._padButtons[idx] = nowDown;
      }
      if (pad.buttons[5]?.pressed || pad.buttons[7]?.pressed) gpSprint = true;
      const dead = (v) => (Math.abs(v) > 0.2 ? v : 0);
      const lx = dead(pad.axes[2] ?? 0);
      const ly = dead(pad.axes[3] ?? 0);
      if (Math.hypot(lx, ly) > 0.2) {
        gx = lx;
        gz = ly;
      }
    }

    // joystick overrides
    let x = kx;
    let z = kz;
    if (Math.hypot(this.joystick.x, this.joystick.z) > 0.15) {
      x = this.joystick.x;
      z = this.joystick.z;
    } else if (Math.hypot(gx, gz) > 0.18) {
      x = gx;
      z = gz;
    }
    const len = Math.hypot(x, z);
    if (len > 1) {
      x /= len;
      z /= len;
    }
    this.move.x = Math.abs(x) < 0.12 ? 0 : x;
    this.move.z = Math.abs(z) < 0.12 ? 0 : z;
    this.sprint = this.down.has('sprint') || gpSprint;
  }

  endFrame() {
    this.pressed.clear();
    this.released.clear();
  }

  // Keyboard aliases used by movement code.
  bindMovement() {
    const add = (code, action) => {
      window.addEventListener('keydown', (e) => {
        if (e.code === code && !e.repeat) this.pressAction(action);
      });
      window.addEventListener('keyup', (e) => {
        if (e.code === code) this.releaseAction(action);
      });
    };
    add('KeyW', 'up');
    add('ArrowUp', 'up');
    add('KeyS', 'down');
    add('ArrowDown', 'down');
    add('KeyA', 'left');
    add('ArrowLeft', 'left');
    add('KeyD', 'right');
    add('ArrowRight', 'right');
  }
}
