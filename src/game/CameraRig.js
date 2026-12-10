// Third-person follow camera behind the human player, plus the high broadcast
// view and the slow menu orbit.
import * as THREE from 'three';
import { clamp, damp } from '../utils/math.js';

export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.mode = 'intro';
    this.thirdSign = 1;
    this.thirdSnap = true;
    this.replayClip = null;
    this.replayT = 0;
    this.replaySnap = true;
    this.focus = new THREE.Vector3(0, 0, 0);
    this.desiredFocus = new THREE.Vector3(0, 0, 0);
    this.look = new THREE.Vector3(0, 1, 0);
    this.shake = 0;
    this.time = 0;
    this.introAngle = 0.7;
    this.transition = 0;
    this.baseHeight = 17.1;
    this.zOffset = 6.5;
    this.userZoom = 1;
    this.camera.position.set(16.1, 19.5, 13.5);
    this.camera.lookAt(0, 1.8, 0);
    this.camera.fov = 48;
    this.camera.updateProjectionMatrix();
  }

  setMode(mode) {
    if (mode === this.mode) return;
    this.mode = mode;
    this.transition = 0;
    if (mode === 'third') this.thirdSnap = true;
    if (mode === 'replay') this.replaySnap = true;
    if (mode === 'show') this.showAngle = -0.8;
  }

  setReplay(clip) {
    this.replayClip = clip;
    this.replayT = 0;
    this.replaySnap = true;
  }

  clearReplay() {
    this.replayClip = null;
  }

  setZoom(z) {
    this.userZoom = clamp(z, 0.8, 1.3);
  }

  kick(strength = 1) {
    this.shake = Math.min(1.2, this.shake + strength);
  }

  update(dt, game) {
    this.time += dt;
    this.transition = Math.min(1, this.transition + dt * 1.5);
    const cam = this.camera;
    let desiredPos = new THREE.Vector3();
    let desiredLook = new THREE.Vector3();

    if (this.mode === 'intro') {
      this.introAngle += dt * 0.045;
      const radius = 20.6;
      const x = Math.cos(this.introAngle) * radius;
      const z = Math.sin(this.introAngle) * radius;
      desiredPos.set(x, 19.2 + Math.sin(this.introAngle * 1.6) * 1.2, z);
      desiredLook.set(0, 1.2, 0);
      cam.position.lerp(desiredPos, 1 - Math.exp(-1.8 * dt));
      this.look.lerp(desiredLook, 1 - Math.exp(-2.5 * dt));
      cam.lookAt(this.look);
      return;
    }

    if (this.mode === 'show' && game) {
      this.updateShow(dt);
      this.applyShake(dt);
      cam.lookAt(this.look);
      return;
    }

    if (this.mode === 'replay' && game) {
      this.updateReplay(dt, game);
      this.applyShake(dt);
      cam.lookAt(this.look);
      return;
    }

    if (this.mode === 'third' && game) {
      this.updateThirdPerson(dt, game);
      this.applyShake(dt);
      cam.lookAt(this.look);
      return;
    }

    if (!game) {
      desiredPos.copy(cam.position);
      desiredLook.copy(this.look);
    } else {
      const ball = game.ball;
      let target = null;
      if (ball.owner) target = ball.owner.pos;
      else if (ball.state !== 'dead') target = ball.pos;
      else target = game.controlled?.pos ?? { x: 0, z: 0 };
      if (game.possession === 'away' && game.controlled && ball.owner?.team.id === 'away') {
        target = {
          x: target.x * 0.55 + game.controlled.pos.x * 0.45,
          z: target.z * 0.55 + game.controlled.pos.z * 0.45,
        };
      }

      // Follow with a bias toward the attacking half so the rim stays visible.
      const attack = game.possession === 'away' ? -1 : 1;
      const lead = ball.owner ? ball.owner.vel : ball.vel;
      this.desiredFocus.x = damp(
        this.desiredFocus.x,
        target.x + clamp(lead.x * 0.26, -2.2, 2.2) + attack * 1.5,
        3.2,
        dt
      );
      this.desiredFocus.z = damp(
        this.desiredFocus.z,
        target.z + clamp(lead.z * 0.2, -1.4, 1.4),
        3.2,
        dt
      );

      // keep the hoop in view when close to a baseline
      this.desiredFocus.x = clamp(this.desiredFocus.x, -11.5, 11.5);
      this.desiredFocus.z = clamp(this.desiredFocus.z, -6.8, 6.8);

      let height = this.baseHeight;
      let zOff = this.zOffset;
      let fov = 47;
      let lookAhead = 2.0;
      if (this.mode === 'high') {
        height = 20.5;
        zOff = 4.3;
        fov = 43;
        lookAhead = 0.2;
      } else if (this.mode === 'broadcast') {
        height = 7.2;
        zOff = 14.5;
        fov = 46;
        lookAhead = 0;
      }
      const speed = Math.hypot(lead.x, lead.z);
      height += clamp(speed * 0.12, 0, 0.9);
      zOff += clamp(speed * 0.05, 0, 0.4);
      const compact = window.innerHeight < 540 ? 0.9 : 1;
      height *= this.userZoom * compact;
      zOff *= this.userZoom * compact;

      desiredPos.set(this.desiredFocus.x, height, this.desiredFocus.z + zOff);
      desiredLook.set(
        this.desiredFocus.x + attack * lookAhead,
        0.8,
        this.desiredFocus.z + (this.mode === 'broadcast' ? 0 : 0.2)
      );

      cam.position.x = damp(cam.position.x, desiredPos.x, 3.4, dt);
      cam.position.y = damp(cam.position.y, desiredPos.y, 3.4, dt);
      cam.position.z = damp(cam.position.z, desiredPos.z, 3.4, dt);
      this.look.x = damp(this.look.x, desiredLook.x, 4.6, dt);
      this.look.y = damp(this.look.y, desiredLook.y, 4.6, dt);
      this.look.z = damp(this.look.z, desiredLook.z, 4.6, dt);
      if (Math.abs(cam.fov - fov) > 0.01) {
        cam.fov = damp(cam.fov, fov, 3, dt);
        cam.updateProjectionMatrix();
      }
    }

    this.applyShake(dt);
    cam.lookAt(this.look);
  }

  updateThirdPerson(dt, game) {
    const cam = this.camera;
    const ball = game.ball;
    const controlled = game.controlled;
    const sign = game.cameraAttackSign || 1;

    // Focus the human player, but keep the ball in frame on defense and when
    // a shot or pass is in the air.
    let fx = controlled?.pos.x ?? ball.pos.x;
    let fz = controlled?.pos.z ?? ball.pos.z;
    if (ball.state === 'shot' || ball.state === 'pass') {
      fx = fx * 0.35 + ball.pos.x * 0.65;
      fz = fz * 0.35 + ball.pos.z * 0.65;
    } else if (controlled && game.possession === 'away' && ball.owner) {
      fx = fx * 0.7 + ball.owner.pos.x * 0.3;
      fz = fz * 0.7 + ball.owner.pos.z * 0.3;
    }

    const snap = this.thirdSnap || sign !== this.thirdSign;
    this.thirdSnap = false;
    this.thirdSign = sign;
    if (snap) {
      this.desiredFocus.set(fx, 0, fz);
    } else {
      this.desiredFocus.x = damp(this.desiredFocus.x, fx, 5.5, dt);
      this.desiredFocus.z = damp(this.desiredFocus.z, fz, 5.5, dt);
    }

    // Keep the camera inside the building and pull it in near a baseline.
    const backLimit = sign > 0 ? this.desiredFocus.x + 18.2 : 18.2 - this.desiredFocus.x;
    const baseDist = 9.4;
    const dist = clamp(Math.min(baseDist, backLimit - 0.8), 3.4, baseDist);
    const height = 6.4 + (baseDist - dist) * 0.28;
    const ahead = 4.4;

    const desiredPos = new THREE.Vector3(
      this.desiredFocus.x - sign * dist,
      height,
      this.desiredFocus.z
    );
    const desiredLook = new THREE.Vector3(
      this.desiredFocus.x + sign * ahead,
      1.25,
      this.desiredFocus.z
    );

    if (snap) {
      cam.position.copy(desiredPos);
      this.look.copy(desiredLook);
    } else {
      cam.position.x = damp(cam.position.x, desiredPos.x, 4.6, dt);
      cam.position.y = damp(cam.position.y, desiredPos.y, 4.6, dt);
      cam.position.z = damp(cam.position.z, desiredPos.z, 4.6, dt);
      this.look.x = damp(this.look.x, desiredLook.x, 6.5, dt);
      this.look.y = damp(this.look.y, desiredLook.y, 6.5, dt);
      this.look.z = damp(this.look.z, desiredLook.z, 6.5, dt);
    }
    const fov = 55;
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }

  updateShow(dt) {
    this.showAngle += dt * 0.16;
    const a = this.showAngle;
    const radius = 9.6;
    this.camera.position.set(Math.sin(a) * radius, 4.6, Math.cos(a) * radius);
    this.look.set(0, 1.25, 0);
    if (Math.abs(this.camera.fov - 52) > 0.01) {
      this.camera.fov = 52;
      this.camera.updateProjectionMatrix();
    }
  }

  updateReplay(dt, game) {
    this.replayT += dt;
    const clip = this.replayClip;
    const sign = clip?.sign ?? (game.ball.pos.x >= 0 ? 1 : -1);
    const ball = game.ball.pos;
    // Stay on the court side, slightly above the action, and drift for a
    // cinematic feel. Follow the ball so the shot is always in frame.
    const target = new THREE.Vector3(
      clamp(ball.x, -13.2, 13.2),
      Math.max(0.8, ball.y),
      clamp(ball.z, -6.8, 6.8)
    );
    const drift = Math.sin(this.replayT * 0.55) * 0.55;
    const desiredPos = new THREE.Vector3(
      target.x - sign * (4.8 + drift),
      3.8 + Math.sin(this.replayT * 0.8) * 0.25,
      clamp(target.z + 5.0, -9.0, 9.0)
    );
    const desiredLook = new THREE.Vector3(target.x, target.y, target.z);
    if (this.replaySnap) {
      this.camera.position.copy(desiredPos);
      this.look.copy(desiredLook);
      this.replaySnap = false;
    } else {
      this.camera.position.x = damp(this.camera.position.x, desiredPos.x, 3.2, dt);
      this.camera.position.y = damp(this.camera.position.y, desiredPos.y, 3.2, dt);
      this.camera.position.z = damp(this.camera.position.z, desiredPos.z, 3.2, dt);
      this.look.x = damp(this.look.x, desiredLook.x, 5.5, dt);
      this.look.y = damp(this.look.y, desiredLook.y, 5.5, dt);
      this.look.z = damp(this.look.z, desiredLook.z, 5.5, dt);
    }
    if (Math.abs(this.camera.fov - 49) > 0.01) {
      this.camera.fov = 49;
      this.camera.updateProjectionMatrix();
    }
  }

  applyShake(dt) {
    const cam = this.camera;
    if (this.shake > 0.001) {
      const s = this.shake * 0.06;
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.y += (Math.random() - 0.5) * s;
      cam.position.z += (Math.random() - 0.5) * s;
      this.shake *= Math.exp(-7 * dt);
    }
  }
}
