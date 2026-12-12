// In-world shot meter: a progress ring wrapped around the shooter's feet.
// The gold arc fills with charge, the green sector is the perfect release
// window, and an overcharge/red flash communicates a late release.
import * as THREE from 'three';
import { clamp } from '../utils/math.js';

const RING_INNER = 0.58;
const RING_OUTER = 0.9;
const SWEET_START = 0.62;
const SWEET_END = 0.79;

export class ShotMeter {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.visible = false;
    this.group.renderOrder = 4;
    scene.add(this.group);

    const discMat = new THREE.MeshBasicMaterial({
      color: 0x050a12,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.disc = new THREE.Mesh(new THREE.CircleGeometry(0.9, 64), discMat);
    this.disc.rotation.x = -Math.PI / 2;
    this.disc.position.y = 0.012;
    this.group.add(this.disc);

    const baseMat = new THREE.MeshBasicMaterial({
      color: 0x0b1524,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.base = new THREE.Mesh(
      new THREE.RingGeometry(RING_INNER, RING_OUTER, 96, 1),
      baseMat
    );
    this.base.rotation.x = -Math.PI / 2;
    this.base.position.y = 0.02;
    this.group.add(this.base);

    const sweetMat = new THREE.MeshBasicMaterial({
      color: 0x63f2a0,
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.sweet = new THREE.Mesh(
      new THREE.RingGeometry(
        RING_INNER,
        RING_OUTER,
        48,
        1,
        SWEET_START * Math.PI * 2,
        (SWEET_END - SWEET_START) * Math.PI * 2
      ),
      sweetMat
    );
    this.sweet.rotation.x = -Math.PI / 2;
    this.sweet.position.y = 0.026;
    this.group.add(this.sweet);

    this.uniforms = {
      uProgress: { value: 0 },
      uSweetStart: { value: SWEET_START },
      uSweetEnd: { value: SWEET_END },
      uOver: { value: 0 },
      uFlash: { value: 0 },
      uFlashColor: { value: new THREE.Color(0xf6c453) },
      uOpacity: { value: 0.95 },
    };
    const progressMat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
      vertexShader: `
        varying vec2 vPos;
        void main() {
          vPos = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uProgress;
        uniform float uSweetStart;
        uniform float uSweetEnd;
        uniform float uOver;
        uniform float uFlash;
        uniform vec3 uFlashColor;
        uniform float uOpacity;
        varying vec2 vPos;
        void main() {
          float a = atan(vPos.y, vPos.x);
          if (a < 0.0) a += 6.28318530718;
          float t = a / 6.28318530718;
          if (t > uProgress) discard;
          vec3 col = vec3(0.96, 0.77, 0.33);
          if (t > uSweetStart && t < uSweetEnd) col = vec3(0.39, 0.95, 0.63);
          if (uOver > 0.5) col = mix(col, vec3(1.0, 0.22, 0.24), 0.72);
          if (uFlash > 0.5) col = uFlashColor;
          gl_FragColor = vec4(col, uOpacity);
        }
      `,
    });
    this.progressMesh = new THREE.Mesh(
      new THREE.RingGeometry(RING_INNER + 0.015, RING_OUTER - 0.015, 96, 1),
      progressMat
    );
    this.progressMesh.rotation.x = -Math.PI / 2;
    this.progressMesh.position.y = 0.032;
    this.progressMesh.renderOrder = 5;
    this.group.add(this.progressMesh);

    this.flashTimer = 0;
    this.visible = false;
  }

  show(player) {
    this.group.visible = true;
    this.visible = true;
    this.flashTimer = 0;
    this.uniforms.uFlash.value = 0;
    this.uniforms.uOver.value = 0;
    this.uniforms.uOpacity.value = 0.95;
    this.uniforms.uProgress.value = 0;
    this.base.material.opacity = 0.72;
    this.sweet.material.opacity = 0.24;
    this.disc.material.opacity = 0.38;
    this.follow(player);
  }

  setProgress(value) {
    this.uniforms.uProgress.value = clamp(value, 0, 1);
    this.uniforms.uOver.value = value > 1.02 ? 1 : 0;
  }

  flash(quality = 0.5) {
    this.group.visible = true;
    this.visible = true;
    this.flashTimer = 0.42;
    this.uniforms.uFlash.value = 1;
    this.uniforms.uProgress.value = 1;
    this.uniforms.uOver.value = 0;
    this.uniforms.uOpacity.value = 1;
    const color = quality >= 0.66 ? 0x63f2a0 : quality >= 0.35 ? 0xf6c453 : 0xff4d5e;
    this.uniforms.uFlashColor.value.setHex(color);
    this.base.material.opacity = 0.3;
    this.sweet.material.opacity = 0;
    this.disc.material.opacity = 0.24;
  }

  follow(player) {
    if (!player) return;
    this.group.position.set(player.pos.x, 0.02, player.pos.z);
  }

  update(dt, player) {
    if (!this.visible) return;
    this.follow(player);
    if (this.flashTimer > 0) {
      this.flashTimer = Math.max(0, this.flashTimer - dt);
      this.uniforms.uOpacity.value = Math.min(1, this.flashTimer / 0.42 + 0.15);
      const pulse = 1 + Math.sin((1 - this.flashTimer / 0.42) * Math.PI) * 0.09;
      this.group.scale.setScalar(pulse);
      if (this.flashTimer <= 0) this.hide();
    } else {
      this.group.scale.setScalar(1 + Math.sin(performance.now() * 0.01) * 0.012);
    }
  }

  hide() {
    this.group.visible = false;
    this.visible = false;
    this.flashTimer = 0;
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((o) => {
      o.geometry?.dispose?.();
      o.material?.dispose?.();
    });
    this.visible = false;
  }
}
