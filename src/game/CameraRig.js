// Top-down broadcast camera that follows the action. Also provides the slow
// orbit used behind the main menu.
import * as THREE from 'three';
import { clamp, damp } from '../utils/math.js';

export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.mode = 'intro';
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

    if (this.shake > 0.001) {
      const s = this.shake * 0.06;
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.y += (Math.random() - 0.5) * s;
      cam.position.z += (Math.random() - 0.5) * s;
      this.shake *= Math.exp(-7 * dt);
    }
    cam.lookAt(this.look);
  }
}
