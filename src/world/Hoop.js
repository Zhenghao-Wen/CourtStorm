// A complete basket: glass backboard, rim, animated net, padded stanchion and
// a live shot-clock display. Built once at +X then cloned with a 180° Y
// rotation for the other end of the floor.
import * as THREE from 'three';
import { COURT } from '../game/constants.js';
import { makeCanvas } from './Textures.js';

const COLUMNS = 12;
const LEVELS = 5;

function buildHoop(factory, teamColor = 0xc8102e) {
  const group = new THREE.Group();
  const rimX = COURT.rimX;

  // --- padded base + pole -------------------------------------------------
  const padMat = new THREE.MeshStandardMaterial({
    color: teamColor,
    roughness: 0.55,
    metalness: 0.05,
  });
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.38, 2.1), padMat);
  base.position.set(16.05, 0.19, 0);
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);

  const baseTrim = new THREE.Mesh(
    new THREE.BoxGeometry(1.28, 0.06, 2.13),
    new THREE.MeshStandardMaterial({ color: 0x0b1220, roughness: 0.4, metalness: 0.5 })
  );
  baseTrim.position.set(16.05, 0.39, 0);
  group.add(baseTrim);

  const steel = new THREE.MeshStandardMaterial({
    color: 0x2b3444,
    roughness: 0.38,
    metalness: 0.85,
  });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 3.7, 16), steel);
  pole.position.set(16.0, 2.05, 0);
  pole.castShadow = true;
  group.add(pole);

  // pole padding
  const polePad = new THREE.Mesh(
    new THREE.CylinderGeometry(0.2, 0.2, 1.55, 18),
    padMat
  );
  polePad.position.set(16.0, 1.05, 0);
  polePad.castShadow = true;
  group.add(polePad);

  // support arm from pole to backboard
  const arm = new THREE.Mesh(new THREE.BoxGeometry(2.95, 0.14, 0.16), steel);
  arm.position.set(14.55, 3.86, 0);
  arm.castShadow = true;
  group.add(arm);

  const armFront = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.55, 0.16), steel);
  armFront.position.set(13.16, 3.62, 0);
  group.add(armFront);

  for (const z of [-0.55, 0.55]) {
    const brace = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.08, 0.1), steel);
    brace.position.set(14.7, 3.95, z);
    brace.rotation.z = 0.16;
    group.add(brace);
  }

  // --- glass backboard ----------------------------------------------------
  const glass = new THREE.Mesh(
    new THREE.BoxGeometry(0.055, COURT.backboardTop - COURT.backboardBottom, COURT.backboardHalfW * 2),
    new THREE.MeshPhysicalMaterial({
      color: 0xd9f2ff,
      metalness: 0,
      roughness: 0.05,
      transparent: true,
      opacity: 0.24,
      envMapIntensity: 1.8,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  glass.position.set(13.1, (COURT.backboardTop + COURT.backboardBottom) / 2, 0);
  group.add(glass);

  const frameMat = new THREE.MeshStandardMaterial({
    color: 0xf2f6ff,
    roughness: 0.35,
    metalness: 0.55,
  });
  const bw = COURT.backboardHalfW * 2;
  const bh = COURT.backboardTop - COURT.backboardBottom;
  const by = (COURT.backboardTop + COURT.backboardBottom) / 2;
  const addFrame = (w, h, y, z) => {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.07, h, w), frameMat);
    bar.position.set(13.08, y, z);
    bar.castShadow = true;
    group.add(bar);
  };
  addFrame(bw + 0.06, 0.055, COURT.backboardTop, 0);
  addFrame(bw + 0.06, 0.055, COURT.backboardBottom, 0);
  addFrame(0.06, bh, by, COURT.backboardHalfW);
  addFrame(0.06, bh, by, -COURT.backboardHalfW);

  // inner square
  const sqMat = new THREE.MeshBasicMaterial({ color: 0xe8eef8 });
  const sqW = 0.59;
  const sqH = 0.45;
  const sqY = 3.05 + 0.15;
  const sqZ = 0;
  const addSq = (w, h, y, z) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), sqMat);
    m.rotation.y = -Math.PI / 2;
    m.position.set(13.07, y, z);
    group.add(m);
  };
  addSq(sqW, 0.035, sqY + sqH / 2, sqZ);
  addSq(sqW, 0.035, sqY - sqH / 2, sqZ);
  addSq(0.035, sqH, sqY, sqZ - sqW / 2);
  addSq(0.035, sqH, sqY, sqZ + sqW / 2);

  // --- rim ----------------------------------------------------------------
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xff5a1f,
    roughness: 0.24,
    metalness: 0.92,
    emissive: 0x3a0b00,
    emissiveIntensity: 0.35,
  });
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(COURT.rimRadius, COURT.rimTube, 14, 44),
    rimMat
  );
  rim.rotation.x = -Math.PI / 2;
  rim.position.set(rimX, COURT.rimHeight, 0);
  rim.castShadow = true;
  group.add(rim);

  // rim brackets
  for (const z of [-0.16, 0.16]) {
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.05, 0.05), rimMat);
    bracket.position.set(13.03, COURT.rimHeight + 0.01, z * 0.85);
    group.add(bracket);
  }
  const mount = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.2, 0.24), rimMat);
  mount.position.set(13.06, COURT.rimHeight - 0.06, 0);
  group.add(mount);

  // --- net ----------------------------------------------------------------
  const netPointsBase = [];
  for (let lv = 0; lv < LEVELS; lv++) {
    const t = lv / (LEVELS - 1);
    const radius = COURT.rimRadius * (1 - 0.42 * t);
    const y = COURT.rimHeight - 0.44 * t;
    for (let i = 0; i < COLUMNS; i++) {
      const a = (i / COLUMNS) * Math.PI * 2;
      netPointsBase.push(new THREE.Vector3(rimX + Math.cos(a) * radius, y, Math.sin(a) * radius));
    }
  }
  const netSegments = [];
  for (let lv = 0; lv < LEVELS - 1; lv++) {
    for (let i = 0; i < COLUMNS; i++) {
      const a = lv * COLUMNS + i;
      const b = lv * COLUMNS + ((i + 1) % COLUMNS);
      netSegments.push(a, b);
      const c = (lv + 1) * COLUMNS + i;
      netSegments.push(a, c);
      const d = (lv + 1) * COLUMNS + i;
      const e = (lv + 1) * COLUMNS + ((i + 1) % COLUMNS);
      netSegments.push(d, e);
      // diagonal cross for a woven look
      const f = lv * COLUMNS + ((i + 1) % COLUMNS);
      const g = (lv + 1) * COLUMNS + i;
      netSegments.push(f, g);
    }
  }
  const netGeo = new THREE.BufferGeometry();
  const netPos = new Float32Array(netSegments.length * 3);
  netGeo.setAttribute('position', new THREE.BufferAttribute(netPos, 3));
  netGeo.setIndex(netSegments);
  const net = new THREE.LineSegments(
    netGeo,
    new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      toneMapped: false,
    })
  );
  net.frustumCulled = false;
  group.add(net);

  // --- shot clock ---------------------------------------------------------
  const scCanvas = makeCanvas(512, 256);
  const scCtx = scCanvas.getContext('2d');
  const scTex = new THREE.CanvasTexture(scCanvas);
  scTex.colorSpace = THREE.SRGBColorSpace;
  const scMat = new THREE.MeshBasicMaterial({
    map: scTex,
    toneMapped: false,
  });
  const scBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.12, 0.34, 0.72),
    new THREE.MeshStandardMaterial({ color: 0x05070b, roughness: 0.45, metalness: 0.5 })
  );
  scBody.position.set(13.15, 4.18, 0);
  group.add(scBody);
  const scFace = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.28), scMat);
  scFace.rotation.y = -Math.PI / 2;
  scFace.position.set(13.08, 4.18, 0);
  group.add(scFace);

  // little red LEDs on the backboard
  const ledMat = new THREE.MeshBasicMaterial({ color: 0xff2a1a, toneMapped: false });
  for (let i = 0; i < 4; i++) {
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 6), ledMat);
    led.position.set(13.07, COURT.backboardTop + 0.02, -0.45 + i * 0.3);
    group.add(led);
  }

  const netState = { impulse: 0, side: 0, time: Math.random() * 10, positions: netPos };
  let lastShotClock = -1;

  const drawShotClock = (seconds) => {
    const txt = String(Math.max(0, Math.ceil(seconds))).padStart(2, '0');
    scCtx.fillStyle = '#03060a';
    scCtx.fillRect(0, 0, 512, 256);
    scCtx.strokeStyle = 'rgba(255,255,255,0.12)';
    scCtx.lineWidth = 6;
    scCtx.strokeRect(8, 8, 496, 240);
    scCtx.font = '700 190px "Bebas Neue", Arial, sans-serif';
    scCtx.textAlign = 'center';
    scCtx.textBaseline = 'middle';
    scCtx.fillStyle = seconds <= 5 ? '#ff2d1a' : '#ff6a2a';
    scCtx.shadowColor = seconds <= 5 ? '#ff2d1a' : '#ff6a2a';
    scCtx.shadowBlur = 26;
    scCtx.fillText(txt, 256, 138);
    scCtx.shadowBlur = 0;
    scCtx.font = '600 30px "Rajdhani", sans-serif';
    scCtx.fillStyle = 'rgba(255,255,255,0.35)';
    scCtx.fillText('SHOT CLOCK', 256, 228);
    scTex.needsUpdate = true;
  };
  drawShotClock(24);

  return {
    group,
    rim,
    net,
    netPointsBase,
    netState,
    setShotClock(sec) {
      const s = Math.max(0, Math.ceil(sec));
      if (s !== lastShotClock) {
        lastShotClock = s;
        drawShotClock(sec);
      }
    },
    triggerNet(strength = 1) {
      netState.impulse = Math.min(1.6, netState.impulse + strength);
      netState.side = Math.random() * Math.PI * 2;
    },
    update(dt) {
      netState.time += dt;
      netState.impulse *= Math.exp(-4.5 * dt);
      const imp = netState.impulse;
      const t = netState.time;
      let idx = 0;
      for (let lv = 0; lv < LEVELS; lv++) {
        const levelT = lv / (LEVELS - 1);
        for (let i = 0; i < COLUMNS; i++) {
          const base = netPointsBase[lv * COLUMNS + i];
          const sway = (0.004 + imp * 0.035) * levelT;
          const wobble = Math.sin(t * (6 + levelT * 7) + i * 0.6 + netState.side) * sway;
          const drop = imp * 0.13 * levelT * Math.sin(t * 10 + i);
          netPos[idx++] = base.x + wobble * 0.8;
          netPos[idx++] = base.y - Math.max(0, drop);
          netPos[idx++] = base.z + wobble;
        }
      }
      netGeo.attributes.position.needsUpdate = true;
    },
  };
}

export class Hoop {
  constructor(factory, sign = 1, teamColor = 0xc8102e) {
    this.sign = sign;
    this.factory = factory;
    const built = buildHoop(factory, teamColor);
    this.parts = built;
    this.group = built.group;
    if (sign < 0) {
      this.group.rotation.y = Math.PI;
    }
    this.group.position.set(0, 0, 0);
  }

  update(dt, shotClock) {
    this.parts.update(dt);
    if (shotClock !== undefined) this.parts.setShotClock(shotClock);
  }

  triggerNet(strength = 1) {
    this.parts.triggerNet(strength);
  }

  get rimPosition() {
    return new THREE.Vector3(this.sign * COURT.rimX, COURT.rimHeight, 0);
  }
}
