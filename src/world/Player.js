// ---------------------------------------------------------------------------
// A fully procedural basketball player: articulated rig, cloth/kit materials,
// locomotion, defensive stance, dribbling, shooting, passing, stealing and
// jumping animations. No external model files are used.
// ---------------------------------------------------------------------------
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { COURT, TEAMS, COLORS } from '../game/constants.js';
import { MocapRig } from './Mocap.js';
import { PlayerVisual } from './PlayerModel.js';
import {
  clamp,
  damp,
  dampAngle,
  angleDiff,
  lerp,
  smoothstep,
  TAU,
} from '../utils/math.js';

const SKIN_TONES = [0x6b4226, 0x8d5524, 0xa9713c, 0x5a3520, 0xc68642, 0xe0ac69];
const HAIR_TONES = [0x0b0b0b, 0x1a1410, 0x2b1a0f, 0x3b2416, 0x111111];

function approach(current, target, maxDelta) {
  const d = target - current;
  if (Math.abs(d) <= maxDelta) return target;
  return current + Math.sign(d) * maxDelta;
}

export class Player {
  constructor({ scene, team, data, index, factory, rng, mocap = null, model = null }) {
    this.scene = scene;
    this.team = team;
    this.data = data;
    this.index = index;
    this.role = data.role;
    this.name = data.name;
    this.number = data.number;
    this.attrs = data;
    this.rng = rng;
    this.mocapSource = mocap;
    this.modelSource = model;
    this.mocapRig = null;
    this.visual = null;
    this.mocapActive = false;
    this.kit = null;
    this.shoeColor = null;
    this.isUser = false;
    this.factory = factory;

    this.pos = new THREE.Vector3(0, 0, 0);
    this.vel = new THREE.Vector3();
    this.input = new THREE.Vector2(); // x, z desired direction (already normalised)
    this.sprint = false;
    this.facing = Math.PI;
    this.targetFacing = Math.PI;
    this.speed = 0;
    this.maxSpeed = 5.1 + (data.speed - 65) * 0.042;
    this.accel = 15 + (data.accel ?? data.speed) * 0.07;
    this.heightScale = data.height / 1.95;
    this.frame = clamp(0.9 + (data.strength - 60) * 0.0035, 0.9, 1.14);
    this.radius = 0.36;

    this.teamHasBall = false;
    this.aiSpeedScale = 1;
    this.charging = false;
    this.chargeJumping = false;
    this.contest = false;
    this.boxOut = false;
    this.chargeStance = false;
    this.chargeTimer = 0;
    this.state = 'idle';
    this.action = null;
    this.hasBall = false;
    this.controlled = false;
    this.showTag = false;
    this.showPassTarget = false;

    this.runPhase = Math.random() * 10;
    this.dribblePhase = 0;
    this.handleSide = 1;
    this.handleSideTarget = 1;
    this.crossoverT = 0;
    this.dribbleVariant = 'cross';
    this.celebrationStyle = 0;
    this.eyeMeshes = [];
    this.mouthMesh = null;
    this.lastDirAngle = 0;
    this.crossoverCooldown = 0;
    this.time = 0;
    this.turnLean = 0;
    this.sideLean = 0;
    this.gait = ((this.number ?? 1) % 5) * 0.11;

    this.jumpY = 0;
    this.jumpVel = 0;
    this.jumpGravity = 13.0;
    this.jumping = false;
    this.landTimer = 0;
    this.stamina = 1;
    this.lastShotResult = null;
    this.stats = {
      points: 0,
      rebounds: 0,
      assists: 0,
      steals: 0,
      blocks: 0,
      fouls: 0,
      turnovers: 0,
      plusMinus: 0,
      fgm: 0,
      fga: 0,
      tpm: 0,
      tpa: 0,
      ftm: 0,
      fta: 0,
    };

    this.targets = {};
    this.root = new THREE.Group();
    this.root.name = `${team.id}-${data.name}`;
    scene.add(this.root);
    this.buildRig();
    this.buildMarkers();
  }

  // -------------------------------------------------------------------------
  // Rig construction
  // -------------------------------------------------------------------------
  buildRig() {
    const d = this.data;
    const team = this.team;
    const skinTone = SKIN_TONES[d.skin ?? 1];
    const hairTone = HAIR_TONES[d.hair ?? 0];
    this.skinColor = skinTone;
    this.hairTone = hairTone;
    const fabric = this.factory.createFabricBump();

    this.mats = {
      skin: new THREE.MeshStandardMaterial({
        color: skinTone,
        roughness: 0.58,
        metalness: 0.02,
        envMapIntensity: 0.35,
      }),
      jersey: new THREE.MeshStandardMaterial({
        color: team.jersey,
        roughness: 0.78,
        metalness: 0.02,
        envMapIntensity: 0.3,
        bumpMap: fabric,
        bumpScale: 0.006,
      }),
      shorts: new THREE.MeshStandardMaterial({
        color: team.shorts,
        roughness: 0.82,
        metalness: 0.02,
        bumpMap: fabric,
        bumpScale: 0.006,
      }),
      trim: new THREE.MeshStandardMaterial({
        color: team.trim,
        roughness: 0.5,
        metalness: 0.15,
      }),
      hair: new THREE.MeshStandardMaterial({ color: hairTone, roughness: 0.92 }),
      shoe: new THREE.MeshStandardMaterial({
        color: d.role === 'C' || d.role === 'PF' ? 0xf0f2f6 : 0x161a22,
        roughness: 0.45,
        metalness: 0.1,
      }),
      sole: new THREE.MeshStandardMaterial({ color: 0xe8e9ee, roughness: 0.6 }),
      sock: new THREE.MeshStandardMaterial({ color: 0xf2f4f8, roughness: 0.9 }),
      dark: new THREE.MeshStandardMaterial({ color: 0x0c1018, roughness: 0.8 }),
      white: new THREE.MeshStandardMaterial({ color: 0xf4f6fa, roughness: 0.6 }),
    };

    // Procedural cloth sway: a tiny vertex displacement at the hems makes the
    // jersey and shorts move with momentum without a physics sim.
    this.clothUniforms = {
      time: { value: 0 },
      sway: { value: 0 },
    };
    const addClothSway = (material, mode) => {
      material.onBeforeCompile = (shader) => {
        shader.uniforms.uClothTime = this.clothUniforms.time;
        shader.uniforms.uClothSway = this.clothUniforms.sway;
        shader.vertexShader =
          'uniform float uClothTime;\nuniform float uClothSway;\n' + shader.vertexShader;
        shader.vertexShader = shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float hem = ${
            mode === 'jersey'
              ? '1.0 - smoothstep(0.0, 0.22, position.y)'
              : 'clamp((0.05 - position.y) / 0.25, 0.0, 1.0)'
          };
          transformed.x += sin(uClothTime * 6.0 + position.y * 18.0 + position.x * 10.0) * uClothSway * hem * 0.018;
          transformed.z += cos(uClothTime * 5.0 + position.x * 12.0) * uClothSway * hem * 0.012;`
        );
      };
      material.customProgramCacheKey = () => 'cloth-' + mode;
    };
    addClothSway(this.mats.jersey, 'jersey');

    this.shoeColor = this.mats.shoe.color.getHex();
    const capsule = (r, len, radial = 10) => new THREE.CapsuleGeometry(r, len, 5, radial);

    this.body = new THREE.Group();
    this.root.add(this.body);

    this.hips = new THREE.Group();
    this.hips.position.y = 0.99;
    this.body.add(this.hips);

    // shorts
    const shorts = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.19, 0.31, 16), this.mats.shorts);
    shorts.geometry.scale(1, 1, 0.82);
    shorts.position.y = -0.05;
    shorts.scale.x = this.frame;
    shorts.castShadow = true;
    this.shortsMesh = shorts;
    this.hips.add(shorts);
    for (const side of [-1, 1]) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.28, 0.06), this.mats.trim);
      stripe.position.set(side * 0.206, -0.05, 0);
      this.hips.add(stripe);
    }
    const waistband = new THREE.Mesh(new THREE.CylinderGeometry(0.212, 0.212, 0.045, 18), this.mats.trim);
    waistband.geometry.scale(1, 1, 0.82);
    waistband.position.y = 0.1;
    this.hips.add(waistband);

    // torso — a separate spine joint lets the character bend at the waist
    // instead of rotating the whole upper body as one stiff block.
    this.spine = new THREE.Group();
    this.spine.position.y = 0.12;
    this.hips.add(this.spine);

    this.torso = new THREE.Group();
    this.torso.position.y = 0;
    this.spine.add(this.torso);
    const jerseyPts = [
      new THREE.Vector2(0.185, 0),
      new THREE.Vector2(0.205, 0.06),
      new THREE.Vector2(0.235, 0.25),
      new THREE.Vector2(0.238, 0.36),
      new THREE.Vector2(0.205, 0.46),
      new THREE.Vector2(0.13, 0.51),
      new THREE.Vector2(0.075, 0.52),
    ];
    const torsoGeo = new THREE.LatheGeometry(jerseyPts, 24);
    torsoGeo.scale(1, 1, 0.74);
    const torsoMesh = new THREE.Mesh(torsoGeo, this.mats.jersey);
    torsoMesh.castShadow = true;
    torsoMesh.receiveShadow = true;
    torsoMesh.scale.x = this.frame;
    torsoMesh.scale.z = 0.94 + (this.frame - 0.9) * 0.4;
    this.jerseyMesh = torsoMesh;
    this.torso.add(torsoMesh);

    // shoulder/neck trim
    const neckRing = new THREE.Mesh(new THREE.TorusGeometry(0.077, 0.017, 8, 20), this.mats.trim);
    neckRing.rotation.x = Math.PI / 2;
    neckRing.position.y = 0.515;
    this.torso.add(neckRing);
    for (const side of [-1, 1]) {
      const sideStripe = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.32, 0.035), this.mats.trim);
      sideStripe.position.set(side * 0.23, 0.27, 0);
      this.torso.add(sideStripe);
      const armRing = new THREE.Mesh(new THREE.TorusGeometry(0.078, 0.012, 6, 16), this.mats.trim);
      armRing.rotation.z = Math.PI / 2;
      armRing.position.set(side * 0.25, 0.43, 0);
      this.torso.add(armRing);
    }

    // number print (back), team mark (front)
    const numTex = this.factory.createJerseyPrint(d.number, d.name, {
      color: '#f8fbff',
      trim: `#${new THREE.Color(team.trim).getHexString()}`,
      back: true,
    });
    const numMat = new THREE.MeshStandardMaterial({
      map: numTex,
      transparent: true,
      roughness: 0.75,
      metalness: 0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const backNum = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.38), numMat);
    backNum.position.set(0, 0.28, -0.169);
    backNum.rotation.y = Math.PI;
    this.torso.add(backNum);

    const logoTex = this.factory.createTeamLogo(
      `#${new THREE.Color(team.jersey).getHexString()}`,
      `#${new THREE.Color(team.trim).getHexString()}`
    );
    const logoMat = new THREE.MeshStandardMaterial({
      map: logoTex,
      transparent: true,
      roughness: 0.7,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const chestLogo = new THREE.Mesh(new THREE.PlaneGeometry(0.115, 0.115), logoMat);
    chestLogo.position.set(0, 0.405, 0.166);
    this.torso.add(chestLogo);

    const frontTex = this.factory.createJerseyPrint(d.number, d.name, {
      color: '#f8fbff',
      trim: `#${new THREE.Color(team.trim).getHexString()}`,
      back: false,
    });
    const frontMat = new THREE.MeshStandardMaterial({
      map: frontTex,
      transparent: true,
      roughness: 0.72,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const frontNum = new THREE.Mesh(new THREE.PlaneGeometry(0.23, 0.23), frontMat);
    frontNum.position.set(0, 0.28, 0.169);
    this.torso.add(frontNum);

    // neck + head
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.1, 12), this.mats.skin);
    neck.position.y = 0.57;
    neck.castShadow = true;
    this.torso.add(neck);
    this.neck = new THREE.Group();
    this.neck.position.y = 0.57;
    this.torso.add(this.neck);
    this.headGroup = new THREE.Group();
    this.headGroup.position.y = 0.11;
    this.neck.add(this.headGroup);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.135, 20, 16), this.mats.skin);
    head.scale.set(0.9, 1.03, 0.92);
    head.castShadow = true;
    this.headGroup.add(head);

    // ears
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 6), this.mats.skin);
      ear.position.set(side * 0.122, 0.005, 0.005);
      ear.scale.set(0.55, 1, 0.8);
      this.headGroup.add(ear);
    }

    // hair cap
    const hair = new THREE.Mesh(
      new THREE.SphereGeometry(0.139, 20, 12, 0, TAU, 0, 1.35),
      this.mats.hair
    );
    hair.position.y = 0.018;
    hair.scale.set(0.92, 1.0, 0.95);
    this.headGroup.add(hair);

    // face
    const scleraMat = new THREE.MeshStandardMaterial({ color: 0xf3ece2, roughness: 0.45 });
    const irisMat = new THREE.MeshStandardMaterial({ color: 0x1a1210, roughness: 0.25 });
    for (const side of [-1, 1]) {
      const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.017, 10, 8), scleraMat);
      sclera.scale.set(0.72, 1, 0.45);
      sclera.position.set(side * 0.043, 0.025, 0.116);
      this.headGroup.add(sclera);
      const iris = new THREE.Mesh(new THREE.SphereGeometry(0.0085, 8, 6), irisMat);
      iris.position.set(side * 0.043, 0.025, 0.13);
      this.headGroup.add(iris);
      this.eyeMeshes.push({ mesh: sclera, baseY: 1 }, { mesh: iris, baseY: 1 });
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.008, 0.012), this.mats.hair);
      brow.position.set(side * 0.043, 0.058, 0.118);
      brow.rotation.z = side * 0.12;
      this.headGroup.add(brow);
    }
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.035, 6), this.mats.skin);
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, -0.005, 0.13);
    this.headGroup.add(nose);
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.008, 0.008), new THREE.MeshStandardMaterial({ color: 0x4a1f1a, roughness: 0.6 }));
    mouth.position.set(0, -0.062, 0.115);
    this.mouthMesh = mouth;
    this.headGroup.add(mouth);

    if (d.headband) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.132, 0.021, 8, 20), this.mats.trim);
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.048;
      band.material = new THREE.MeshStandardMaterial({ color: 0x141820, roughness: 0.85 });
      this.headGroup.add(band);
    }

    // Hair / facial-hair variants keep the roster from looking cloned.
    const style = (this.number + (this.index || 0)) % 4;
    if (style === 1) {
      const curlGeo = new THREE.SphereGeometry(0.045, 8, 6);
      for (let ci = 0; ci < 9; ci++) {
        const curl = new THREE.Mesh(curlGeo, this.mats.hair);
        const a = (ci / 9) * TAU;
        curl.position.set(Math.cos(a) * 0.1, 0.06 + Math.sin(ci * 1.7) * 0.035, Math.sin(a) * 0.085);
        curl.scale.set(0.8, 0.65, 0.8);
        this.headGroup.add(curl);
      }
    } else if (style === 2) {
      for (let bi = 0; bi < 4; bi++) {
        const braid = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.01, 0.16, 6), this.mats.hair);
        braid.position.set(-0.075 + bi * 0.05, 0.09, -0.075);
        braid.rotation.x = -0.35;
        this.headGroup.add(braid);
      }
    } else if (style === 3 && !d.headband) {
      const beard = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 6), this.mats.hair);
      beard.scale.set(0.92, 0.52, 0.55);
      beard.position.set(0, -0.045, 0.085);
      this.headGroup.add(beard);
    }

    // --- arms ---
    const makeArm = (side) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.255 * this.frame, 0.44, 0);
      this.torso.add(shoulder);

      // sleeve
      // rounded deltoid makes the shoulder read as anatomy, not a stick joint
      const deltoid = new THREE.Mesh(new THREE.SphereGeometry(0.079, 12, 10), this.mats.jersey);
      deltoid.scale.set(0.95, 1.05, 0.9);
      deltoid.position.y = -0.01;
      deltoid.castShadow = true;
      shoulder.add(deltoid);
      const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.072, 0.14, 12), this.mats.jersey);
      sleeve.position.y = -0.08;
      sleeve.castShadow = true;
      shoulder.add(sleeve);
      const sleeveTrim = new THREE.Mesh(new THREE.CylinderGeometry(0.074, 0.074, 0.015, 12), this.mats.trim);
      sleeveTrim.position.y = -0.12;
      shoulder.add(sleeveTrim);

      const upper = new THREE.Mesh(capsule(0.064, 0.17, 10), this.mats.skin);
      upper.position.y = -0.17;
      upper.castShadow = true;
      shoulder.add(upper);

      if (d.sleeve && side === 1) {
        const compression = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.058, 0.3, 12), this.mats.dark);
        compression.position.y = -0.2;
        shoulder.add(compression);
      }

      const elbow = new THREE.Group();
      elbow.position.y = -0.3;
      shoulder.add(elbow);
      const elbowJoint = new THREE.Mesh(new THREE.SphereGeometry(0.052, 10, 8), this.mats.skin);
      elbowJoint.castShadow = true;
      elbow.add(elbowJoint);
      const fore = new THREE.Mesh(capsule(0.054, 0.17, 10), this.mats.skin);
      fore.position.y = -0.15;
      fore.castShadow = true;
      elbow.add(fore);
      const hand = new THREE.Group();
      hand.position.y = -0.3;
      elbow.add(hand);
      const palm = new THREE.Mesh(new THREE.SphereGeometry(0.057, 10, 8), this.mats.skin);
      palm.scale.set(0.85, 1.15, 0.6);
      palm.castShadow = true;
      hand.add(palm);
      if (d.wrist && side === 1) {
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 6, 12), this.mats.trim);
        band.rotation.x = Math.PI / 2;
        band.position.y = 0.035;
        hand.add(band);
      }
      // A compact palm/knuckle silhouette reads better at gameplay distance
      // than long separated primitive fingers, which looked like claws.
      const knuckleGeo = new THREE.SphereGeometry(0.011, 6, 5);
      for (let f = 0; f < 3; f++) {
        const knuckle = new THREE.Mesh(knuckleGeo, this.mats.skin);
        knuckle.position.set((f - 1) * 0.022, -0.038, -0.022);
        knuckle.scale.set(1, 0.7, 0.65);
        hand.add(knuckle);
      }
      const anchor = new THREE.Object3D();
      anchor.position.set(0, -0.02, 0.02);
      hand.add(anchor);
      return { shoulder, elbow, hand, anchor };
    };
    this.armR = makeArm(1);
    this.armL = makeArm(-1);

    // --- legs ---
    const makeLeg = (side) => {
      const hip = new THREE.Group();
      hip.position.set(side * 0.105 * this.frame, -0.04, 0);
      this.hips.add(hip);
      const thigh = new THREE.Mesh(capsule(0.095, 0.27, 10), this.mats.skin);
      thigh.position.y = -0.24;
      thigh.castShadow = true;
      hip.add(thigh);
      // short leg creates a proper pair of basketball shorts instead of a skirt
      const shortLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.106, 0.095, 0.21, 12), this.mats.shorts);
      shortLeg.position.set(0, -0.12, 0);
      shortLeg.castShadow = true;
      hip.add(shortLeg);
      const shortHem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.096, 0.096, 0.014, 18),
        this.mats.trim
      );
      shortHem.position.set(0, -0.225, 0);
      hip.add(shortHem);
      const knee = new THREE.Group();
      knee.position.y = -0.47;
      hip.add(knee);
      const kneeJoint = new THREE.Mesh(new THREE.SphereGeometry(0.071, 10, 8), this.mats.skin);
      kneeJoint.castShadow = true;
      knee.add(kneeJoint);
      const shin = new THREE.Mesh(capsule(0.077, 0.27, 10), this.mats.skin);
      shin.position.y = -0.22;
      shin.castShadow = true;
      knee.add(shin);
      // sock
      const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.077, 0.066, 0.26, 10), this.mats.sock);
      sock.position.y = -0.335;
      knee.add(sock);
      const sockStripe = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.078, 0.016, 10), this.mats.trim);
      sockStripe.position.y = -0.215;
      knee.add(sockStripe);
      const ankle = new THREE.Group();
      ankle.position.y = -0.46;
      knee.add(ankle);
      const shoe = new THREE.Mesh(new RoundedBoxGeometry(0.15, 0.11, 0.32, 3, 0.045), this.mats.shoe);
      shoe.position.set(0, -0.015, 0.07);
      shoe.castShadow = true;
      ankle.add(shoe);
      const sole = new THREE.Mesh(new RoundedBoxGeometry(0.155, 0.035, 0.335, 2, 0.02), this.mats.sole);
      sole.position.set(0, -0.073, 0.07);
      ankle.add(sole);
      // team-colour speed stripe + heel tab
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.045, 0.18), this.mats.trim);
      stripe.position.set(side * 0.076, -0.02, 0.08);
      ankle.add(stripe);
      const heel = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.025), this.mats.trim);
      heel.position.set(0, 0.01, -0.06);
      ankle.add(heel);
      // ankle collar
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.06, 10), this.mats.shoe);
      collar.position.set(0, 0.03, 0.01);
      ankle.add(collar);
      // laces
      for (let li = 0; li < 3; li++) {
        const lace = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.006, 0.012), this.mats.white);
        lace.position.set(0, 0.046, 0.035 + li * 0.045);
        ankle.add(lace);
      }
      return { hip, knee, ankle };
    };
    this.legR = makeLeg(1);
    this.legL = makeLeg(-1);

    // targets for every joint
    this.j = {
      spine: this.spine,
      torso: this.torso,
      hips: this.hips,
      neck: this.neck,
      head: this.headGroup,
      wristR: this.armR.hand,
      wristL: this.armL.hand,
      shoulderR: this.armR.shoulder,
      elbowR: this.armR.elbow,
      shoulderL: this.armL.shoulder,
      elbowL: this.armL.elbow,
      thighR: this.legR.hip,
      kneeR: this.legR.knee,
      ankleR: this.legR.ankle,
      thighL: this.legL.hip,
      kneeL: this.legL.knee,
      ankleL: this.legL.ankle,
    };
    for (const key of Object.keys(this.j)) {
      this.targets[key] = { x: 0, y: 0, z: 0 };
    }
    this.bodyTargetY = 0;

    // soft blob shadow
    const shadowTex = this.factory.createShadowBlob();
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.15, 1.15),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      })
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.011;
    this.shadow.renderOrder = 1;
    this.scene.add(this.shadow);
  }

  buildMarkers() {
    const teamColor = this.team.id === 'home' ? 0xf6c453 : 0x31d7e8;
    this.marker = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.5, 36),
      new THREE.MeshBasicMaterial({
        color: teamColor,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        toneMapped: false,
      })
    );
    this.marker.rotation.x = -Math.PI / 2;
    this.marker.position.y = 0.018;
    this.marker.visible = false;
    this.marker.renderOrder = 3;
    this.scene.add(this.marker);

    this.tagTex = this.factory.createNumberSprite(
      this.number,
      this.team.id === 'home' ? '#f6c453' : '#31d7e8'
    );
    this.tag = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.tagTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.9,
      })
    );
    this.tag.scale.set(0.42, 0.42, 0.42);
    this.tag.visible = false;
    this.scene.add(this.tag);

    this.chevron = new THREE.Mesh(
      new THREE.ConeGeometry(0.1, 0.18, 4),
      new THREE.MeshBasicMaterial({ color: teamColor, toneMapped: false })
    );
    this.chevron.rotation.x = Math.PI;
    this.chevron.position.y = 2.25;
    this.chevron.visible = false;
    this.scene.add(this.chevron);
    this.initMocap();
    if (this.modelSource) this.visual = new PlayerVisual(this.modelSource[this.team.id] || this.modelSource, this);
  }

  // -------------------------------------------------------------------------
  // Public helpers
  // -------------------------------------------------------------------------
  get isActionLocked() {
    return !!this.action && this.action.type !== 'celebrate';
  }

  setPosition(x, z) {
    this.pos.set(x, 0, z);
    this.vel.set(0, 0, 0);
    this.root.position.set(x, 0, z);
  }

  faceToward(x, z, instant = false) {
    const angle = Math.atan2(x - this.pos.x, z - this.pos.z);
    this.targetFacing = angle;
    if (instant) this.facing = angle;
  }

  onShotReleased(ball) {
    // Hook for gameplay / future accessories; kept for the Ball API contract.
  }

  onGainBall() {
    this.hasBall = true;
    this.handleSide = 1;
    this.handleSideTarget = 1;
    this.crossoverT = 0;
    this.dribblePhase = 0;
    this.action = null;
    this.state = 'dribble';
  }

  onLoseBall() {
    this.hasBall = false;
    if (this.state === 'dribble') this.state = 'idle';
  }

  beginShot(kind = 'jumper', instant = false) {
    if (this.action) return;
    const durations = {
      jumper: 0.92,
      freeThrow: 1.15,
      layup: 0.82,
      dunk: 1.0,
      stepback: 1.0,
      eurostep: 0.88,
    };
    const releases = {
      jumper: 0.47,
      freeThrow: 0.68,
      layup: 0.42,
      dunk: 0.52,
      stepback: 0.56,
      eurostep: 0.44,
    };
    const release = releases[kind] ?? 0.47;
    this.action = {
      type: 'shoot',
      kind,
      // A charged release skips the wind-up: the player already gathered and
      // jumped while holding the ring, so start the action at its release pose.
      t: instant ? release : 0,
      duration: durations[kind] ?? 0.92,
      release: instant ? 0.02 : release,
      released: false,
      instant,
      faceAngle: this.facing,
    };
    this.state = 'shoot';
    this.hasBall = true; // ball stays until Game launches it
  }

  beginPumpFake() {
    if (this.action || !this.hasBall) return false;
    this.action = {
      type: 'pumpfake',
      t: 0,
      duration: 0.55,
      release: 999,
      released: true,
      faceAngle: this.facing,
    };
    this.state = 'pumpfake';
    return true;
  }

  beginPass(faceAngle = this.facing) {
    this.action = {
      type: 'pass',
      t: 0,
      duration: 0.34,
      release: 0.1,
      released: false,
      faceAngle,
    };
    this.state = 'pass';
  }

  beginSteal(faceAngle = this.facing) {
    if (this.action) return;
    this.action = {
      type: 'steal',
      t: 0,
      duration: 0.48,
      release: 0.16,
      released: false,
      faceAngle,
    };
    this.state = 'steal';
  }

  beginChargeJump() {
    if (this.jumping) return false;
    this.jumping = true;
    // The jump begins at the pump-fake threshold (0.16 of the 0.72s meter,
    // ~0.115s). With this gravity it reaches its apex at ~0.51s, exactly the
    // centre of the green release window.
    this.jumpGravity = 10.0;
    this.jumpVel = 3.93;
    this.chargeJumping = true;
    this.state = 'dribble';
    return true;
  }

  endChargeJump() {
    this.chargeJumping = false;
  }

  beginJump(kind = 'block', power = 1) {
    if (this.jumping) return;
    if (this.action && this.action.type !== 'jump') return;
    this.jumping = true;
    this.jumpGravity = 13.0;
    this.jumpVel = 5.35 * power;
    this.action = {
      type: 'jump',
      kind,
      t: 0,
      duration: 0.8,
      released: false,
      faceAngle: this.facing,
    };
    this.state = 'jump';
  }

  celebrate(style = null) {
    this.celebrationStyle = style == null ? this.number % 3 : style;
    this.action = { type: 'celebrate', t: 0, duration: 1.4, released: true };
    this.state = 'celebrate';
  }

  beginDunkHang(hoopSign = 1) {
    const rimX = hoopSign * COURT.rimX;
    const targetX = rimX - hoopSign * 0.18;
    const startX = this.pos.x;
    const startZ = this.pos.z;
    this.jumpY = 0;
    this.jumpVel = 0;
    this.jumping = false;
    this.chargeJumping = false;
    this.vel.set(0, 0, 0);
    this.action = {
      type: 'dunkHang',
      t: 0,
      duration: 1.55,
      released: true,
      startX,
      startZ,
      targetX,
      targetZ: 0,
      faceAngle: Math.atan2(rimX - targetX, 0),
    };
    this.state = 'dunkHang';
    this.faceToward(rimX, 0, true);
  }

  reactFoul() {
    this.action = { type: 'foul', t: 0, duration: 1.0, released: true };
    this.state = 'foul';
  }

  setKit(kit, shoeColor) {
    if (!kit) return;
    this.mats.jersey.color.setHex(kit.jersey);
    this.mats.shorts.color.setHex(kit.shorts);
    this.mats.trim.color.setHex(kit.trim);
    if (shoeColor != null) this.mats.shoe.color.setHex(shoeColor);
    this.kit = kit;
    this.visual?.setKit(kit, shoeColor);
  }

  setContest(value) {
    this.contest = !!value && !this.charging;
    if (this.contest) this.boxOut = false;
  }

  setBoxOut(value) {
    this.boxOut = !!value && !this.charging;
    if (this.boxOut) this.contest = false;
  }

  setChargeStance(value) {
    this.chargeStance = !!value;
    if (this.chargeStance) {
      this.contest = false;
      this.boxOut = false;
      this.chargeTimer = 1.4;
    }
  }

  // -------------------------------------------------------------------------
  // Update
  // -------------------------------------------------------------------------
  initMocap() {
    if (this.mocapSource && !this.mocapRig) {
      this.mocapRig = new MocapRig(this.mocapSource, this);
    }
  }

  update(dt, game) {
    this.time += dt;
    if (this.clothUniforms) {
      this.clothUniforms.time.value = this.time;
      this.clothUniforms.sway.value = clamp(this.speed / 5.5 + Math.abs(this.turnLean || 0) * 0.6, 0, 1.3);
    }
    if (this.chargeTimer > 0) {
      this.chargeTimer = Math.max(0, this.chargeTimer - dt);
      if (this.chargeTimer <= 0) this.chargeStance = false;
    }
    this.updateFace(dt);
    this.updateAction(dt, game);
    this.updateMovement(dt, game);
    this.updateDunkHang(dt);
    this.updateDribble(dt, game);
    this.updateJump(dt);
    this.computePose(dt, game);
    this.applyPose(dt);

    this.root.position.set(this.pos.x, 0, this.pos.z);
    this.root.rotation.y = this.facing;
    this.root.scale.setScalar(this.heightScale);
    this.root.updateWorldMatrix(true, true);
    this.mocapActive = false;
    if (this.mocapRig) this.mocapRig.update(this, game, dt);
    this.visual?.update(game, dt);

    // shadow
    this.shadow.position.set(this.pos.x, 0.011, this.pos.z);
    const air = Math.max(0, this.jumpY);
    this.shadow.scale.setScalar(clamp(1 - air * 0.35, 0.6, 1));
    this.shadow.material.opacity = clamp(0.42 - air * 0.2, 0.12, 0.42);

    // marker
    this.marker.visible = this.controlled && !this.charging;
    if (this.marker.visible) {
      this.marker.position.set(this.pos.x, 0.018, this.pos.z);
      const pulse = 1 + Math.sin(this.time * 5) * 0.05;
      this.marker.scale.setScalar(pulse);
      this.marker.material.opacity = 0.75 + Math.sin(this.time * 5) * 0.2;
    }
    this.tag.visible = false;
    this.tag.position.set(this.pos.x, this.pos.y + 2.35 + this.jumpY, this.pos.z);
    this.tag.material.opacity = this.isUser ? 0.92 : 0.65;
    this.chevron.visible = this.controlled;
    if (this.controlled) {
      this.chevron.position.set(this.pos.x, 2.55 + this.jumpY + Math.sin(this.time * 4) * 0.06, this.pos.z);
    }
  }

  updateFace(dt) {
    if (!this.eyeMeshes.length) return;
    const blinkPhase = (this.time * 0.9 + this.number * 0.37) % 4.1;
    const blink = blinkPhase < 0.1 ? 0.12 : 1;
    for (const e of this.eyeMeshes) e.mesh.scale.y = e.baseY * blink;
    if (this.mouthMesh) {
      const open = this.action?.type === 'celebrate' || this.action?.type === 'shoot' || this.action?.type === 'pass';
      this.mouthMesh.scale.y = open ? 1.7 : 1;
    }
  }

  updateAction(dt, game) {
    if (!this.action) return;
    const a = this.action;
    a.t += dt;
    // Game polls a.released and calls the gameplay action at the right moment.
    if (a.t >= a.duration) {
      this.action = null;
      if (a.type !== 'jump') {
        this.state = this.hasBall ? 'dribble' : 'idle';
      }
    }
  }

  updateJump(dt) {
    if (!this.jumping) {
      this.jumpY = Math.max(0, this.jumpY - dt * 6);
      return;
    }
    this.jumpVel -= this.jumpGravity * dt;
    this.jumpY += this.jumpVel * dt;
    if (this.jumpY <= 0) {
      this.jumpY = 0;
      this.jumpVel = 0;
      this.jumping = false;
      this.chargeJumping = false;
      this.landTimer = 0.2;
      if (this.action?.type === 'jump') this.action = null;
      if (this.state === 'jump') this.state = 'idle';
    }
  }

  updateMovement(dt, game) {
    const inboundLocked = !!(game?.inboundPassRequired && game.inbounder === this);
    const locked = this.isActionLocked || inboundLocked;
    const ball = game?.ball;
    let ix = this.input.x;
    let iz = this.input.y;
    const mag = Math.hypot(ix, iz);
    if (mag > 1) {
      ix /= mag;
      iz /= mag;
    }
    const inputMag = Math.min(1, mag);

    // stamina
    const sprinting = this.sprint && inputMag > 0.1 && this.stamina > 0.06 && !locked;
    if (sprinting) this.stamina = Math.max(0, this.stamina - dt * 0.055);
    else this.stamina = Math.min(1, this.stamina + dt * 0.035);
    const staminaFactor = 0.8 + 0.2 * this.stamina;

    let maxSpeed = this.maxSpeed * staminaFactor * (this.aiSpeedScale || 1);
    if (this.hasBall) maxSpeed *= 0.93;
    if (this.charging) maxSpeed *= 0.68;
    if (this.teamHasBall && !this.hasBall && this.state === 'defense') maxSpeed *= 0.88;
    if (sprinting) maxSpeed *= 1.28;
    if (game?.state === 'freeThrow') maxSpeed = 0;
    if (locked) maxSpeed = 0;
    if (this.jumpY > 0) maxSpeed *= 0.5;
    if (this.chargeStance) maxSpeed = 0;
    else if (this.contest) maxSpeed *= 0.78;
    else if (this.boxOut) maxSpeed *= 0.72;

    const desiredX = ix * maxSpeed * inputMag;
    const desiredZ = iz * maxSpeed * inputMag;
    const accel = this.accel * (locked ? 2.2 : 1);
    this.vel.x = approach(this.vel.x, desiredX, accel * dt);
    this.vel.z = approach(this.vel.z, desiredZ, accel * dt);
    if (inboundLocked) {
      // The inbounder must stand still until the pass is released.
      this.vel.set(0, 0, 0);
    }
    if (inputMag < 0.05 && !locked) {
      const fr = Math.exp(-9 * dt);
      this.vel.x *= fr;
      this.vel.z *= fr;
    }

    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;

    // Signature move footwork: step-back retreat / euro-step lateral lunge.
    if (this.action?.type === 'shoot') {
      const a = this.action;
      if (a.kind === 'stepback' && a.t > 0.02 && a.t < 0.34) {
        const f = a.faceAngle ?? this.facing;
        this.pos.x -= Math.sin(f) * 4.6 * dt;
        this.pos.z -= Math.cos(f) * 4.6 * dt;
      } else if (a.kind === 'eurostep' && a.t > 0.02 && a.t < 0.30) {
        const f = a.faceAngle ?? this.facing;
        const side = a.euroSide ?? 1;
        this.pos.x += Math.cos(f) * side * 2.3 * dt;
        this.pos.z += -Math.sin(f) * side * 2.3 * dt;
      }
    }
    this.speed = Math.hypot(this.vel.x, this.vel.z);

    // keep players on the apron
    const boundX = COURT.halfL + 1.8;
    const boundZ = COURT.halfW + 1.8;
    if (this.pos.x > boundX) {
      this.pos.x = boundX;
      this.vel.x = Math.min(0, this.vel.x);
    } else if (this.pos.x < -boundX) {
      this.pos.x = -boundX;
      this.vel.x = Math.max(0, this.vel.x);
    }
    if (this.pos.z > boundZ) {
      this.pos.z = boundZ;
      this.vel.z = Math.min(0, this.vel.z);
    } else if (this.pos.z < -boundZ) {
      this.pos.z = -boundZ;
      this.vel.z = Math.max(0, this.vel.z);
    }

    // facing
    let target;
    if (this.action) {
      target = this.action.faceAngle ?? this.facing;
    } else if (this.speed > 0.35) {
      target = Math.atan2(this.vel.x, this.vel.z);
    } else if (this.hasBall) {
      // A stationary ball-handler must face the attacking basket. Looking at
      // their own dribbling ball made the character slowly spin in place.
      const attack = this.team.id === 'home' ? 1 : -1;
      target = Math.atan2(attack * 12.75 - this.pos.x, -this.pos.z);
    } else if (ball && ball.owner) {
      target = Math.atan2(ball.owner.pos.x - this.pos.x, ball.owner.pos.z - this.pos.z);
    } else if (ball) {
      target = Math.atan2(ball.pos.x - this.pos.x, ball.pos.z - this.pos.z);
    } else {
      target = this.facing;
    }
    this.targetFacing = target;
    const turnRate = this.action ? 6 : this.speed > 3 ? 10 : 14;
    const turnDelta = angleDiff(target, this.facing);
    this.facing = dampAngle(this.facing, target, turnRate, dt);
    // Lean into cuts and lateral movement. This is applied at the spine so
    // the feet keep their own balance while the upper body carries momentum.
    const rightX = Math.cos(this.facing);
    const rightZ = -Math.sin(this.facing);
    const strafe = this.vel.x * rightX + this.vel.z * rightZ;
    this.sideLean = damp(this.sideLean, clamp(strafe * 0.035, -0.16, 0.16), 7, dt);
    this.turnLean = damp(
      this.turnLean,
      clamp(turnDelta * 0.8 + this.sideLean, -0.42, 0.42),
      7,
      dt
    );
  }

  updateDunkHang() {
    const a = this.action;
    if (!a || a.type !== 'dunkHang') return;
    const u = smoothstep(clamp(a.t / 0.22, 0, 1));
    this.pos.x = lerp(a.startX, a.targetX, u);
    this.pos.z = lerp(a.startZ, a.targetZ, u);
    this.vel.set(0, 0, 0);
  }

  updateDribble(dt, game) {
    this.crossoverCooldown = Math.max(0, this.crossoverCooldown - dt);
    if (!this.hasBall) {
      this.handleSideTarget = 1;
      this.dribblePhase = 0;
      return;
    }
    const speed = this.speed;
    const rate = 1.35 + Math.min(0.6, speed * 0.07);
    this.dribblePhase += dt * TAU * rate;

    // sharp direction changes produce crossovers
    const inputMag = Math.hypot(this.input.x, this.input.y);
    if (inputMag > 0.25 && !this.action) {
      const ang = Math.atan2(this.input.x, this.input.y);
      if (this.crossoverCooldown <= 0 && this.timeSinceDir === undefined) this.timeSinceDir = 0;
      const diff = Math.abs(Math.atan2(Math.sin(ang - this.lastDirAngle), Math.cos(ang - this.lastDirAngle)));
      if (diff > 1.15 && this.crossoverCooldown <= 0) {
        this.handleSideTarget *= -1;
        this.crossoverT = 0.26;
        this.dribbleVariant = diff > 2.25 ? 'behind' : this.number % 3 === 0 ? 'between' : 'cross';
        this.crossoverCooldown = 0.5;
      }
      this.lastDirAngle = ang;
    }
    if (this.crossoverT > 0) {
      this.crossoverT = Math.max(0, this.crossoverT - dt);
    }
    this.handleSide = damp(this.handleSide, this.handleSideTarget, 20, dt);
  }

  // -------------------------------------------------------------------------
  // Animation pose
  // -------------------------------------------------------------------------
  computePose(dt, game) {
    const t = this.targets;
    for (const key in t) {
      t[key].x = 0;
      t[key].y = 0;
      t[key].z = 0;
    }
    let bodyY = 0;
    const speed = this.speed;
    const amp = clamp(speed / 5.2, 0, 1);
    const phase = this.runPhase;
    const action = this.action;
    const dribbling = this.hasBall && this.state === 'dribble' && !this.charging;

    // Base locomotion -----------------------------------------------------
    if (speed > 0.15) {
      this.runPhase += dt * (5.2 + speed * 1.05);
    }
    const loco = speed > 0.15 ? amp : 0;
    const gait = this.gait || 0;
    const swing = Math.sin(phase + gait);
    const swingB = Math.sin(phase + Math.PI + gait);
    const lean = this.turnLean || 0;

    // Longer stride, higher knee lift, foot roll and a two-beat vertical bob.
    t.thighR.x = swing * 0.84 * loco;
    t.thighL.x = swingB * 0.84 * loco;
    t.kneeR.x = 0.07 + Math.max(0, Math.sin(phase + gait + 2.0)) * 1.08 * loco;
    t.kneeL.x = 0.07 + Math.max(0, Math.sin(phase + gait + Math.PI + 2.0)) * 1.08 * loco;
    t.ankleR.x = -t.kneeR.x * 0.3 + Math.sin(phase + gait + 1.1) * 0.16 * loco;
    t.ankleL.x = -t.kneeL.x * 0.3 + Math.sin(phase + gait + Math.PI + 1.1) * 0.16 * loco;

    // Hips and shoulders counter-rotate while the spine bends into the turn.
    t.hips.y = -swing * 0.13 * loco;
    t.spine.y = swing * 0.055 * loco;
    t.torso.y = swing * 0.09 * loco;
    t.spine.x = 0.032 + speed * 0.005;
    t.torso.x = 0.018 + speed * 0.003;
    t.hips.z = -lean * 0.18 + swing * 0.025 * loco;
    t.spine.z = lean * 0.58 + swing * 0.016 * loco;
    t.torso.z = lean * 0.24;

    // Arms swing in opposition to the legs, with elbows leading the motion.
    t.shoulderR.x = -swingB * 0.72 * loco - 0.02;
    t.shoulderL.x = -swing * 0.72 * loco - 0.02;
    t.shoulderR.y = swing * 0.045 * loco;
    t.shoulderL.y = swing * 0.045 * loco;
    t.shoulderR.z = 0.12 + swing * 0.025 * loco;
    t.shoulderL.z = -0.12 + swing * 0.025 * loco;
    t.elbowR.x = -0.32 - Math.max(0, swingB) * 0.48 * loco;
    t.elbowL.x = -0.32 - Math.max(0, swing) * 0.48 * loco;
    bodyY += Math.abs(Math.sin(phase * 2 + gait)) * 0.04 * loco;
    t.head.y -= swing * 0.035 * loco;
    t.head.x += Math.sin(phase * 2 + gait) * 0.012 * loco;
    t.neck.x += 0.018 + speed * 0.002;
    t.neck.y += swing * 0.018 * loco;
    t.wristR.x += 0.02 + Math.max(0, swingB) * 0.08 * loco;
    t.wristL.x += 0.02 + Math.max(0, swing) * 0.08 * loco;

    // Idle breathing / weight shift keeps the characters alive while standing.
    const isIdle = speed < 0.35 && !action;
    if (isIdle) {
      const b = Math.sin(this.time * 1.75 + this.number * 0.7);
      const sway = Math.sin(this.time * 0.82 + this.number * 0.95);
      bodyY += b * 0.005;
      t.torso.x += b * 0.01;
      t.spine.x += b * 0.008;
      t.spine.z += sway * 0.026;
      t.hips.z += sway * 0.018;
      t.torso.y += sway * 0.035;
      t.hips.y += sway * 0.015;
      t.shoulderR.z += b * 0.025 + sway * 0.018;
      t.shoulderL.z -= b * 0.025 + sway * 0.018;
      t.shoulderR.x += sway * 0.03;
      t.shoulderL.x -= sway * 0.03;
      t.kneeR.x += 0.02 + Math.max(0, sway) * 0.03;
      t.kneeL.x += 0.02 + Math.max(0, -sway) * 0.03;
      t.head.y = Math.sin(this.time * 0.55 + this.number) * 0.16;
      t.head.z = -sway * 0.025;
      t.neck.y += t.head.y * 0.25;
      t.neck.z -= sway * 0.012;
      t.wristR.x += sway * 0.015;
      t.wristL.x -= sway * 0.015;
    }

    // Heads follow the ball / basket instead of staying locked to the chest.
    if (this.hasBall) {
      const attack = this.team.id === 'home' ? 1 : -1;
      const hoopAngle = Math.atan2(attack * 12.75 - this.pos.x, -this.pos.z);
      t.head.y = clamp(angleDiff(this.facing, hoopAngle) * 0.35, -0.55, 0.55);
    } else if (game?.ball?.owner && game.ball.owner !== this) {
      const ballAngle = Math.atan2(
        game.ball.owner.pos.x - this.pos.x,
        game.ball.owner.pos.z - this.pos.z
      );
      t.head.y = clamp(angleDiff(this.facing, ballAngle) * 0.25, -0.4, 0.4);
    }

    // Defensive stance ----------------------------------------------------
    const isDefense = this.state === 'defense';
    if (isDefense) {
      const shuffle = Math.sin(phase * 1.8) * 0.12 * (0.3 + loco);
      bodyY -= 0.1 + Math.abs(Math.sin(this.time * 3.4)) * 0.006;
      t.thighR.x = -0.22 + shuffle * loco;
      t.thighL.x = -0.22 - shuffle * loco;
      t.thighR.z = 0.16;
      t.thighL.z = -0.16;
      t.kneeR.x = 0.74;
      t.kneeL.x = 0.74;
      t.torso.x = 0.13;
      t.shoulderR.x = -0.55;
      t.shoulderL.x = -0.55;
      t.shoulderR.z = 0.92 + shuffle * 0.8;
      t.shoulderL.z = -0.92 - shuffle * 0.8;
      t.elbowR.x = -0.85;
      t.elbowL.x = -0.85;
      t.head.x = -0.04;
      const hand = Math.sin(this.time * 3.2 + phase * 0.45) * 0.13;
      t.spine.z += this.turnLean * 0.18;
      t.spine.x += 0.035;
      t.shoulderR.z += hand;
      t.shoulderL.z -= hand;
      t.elbowR.x -= Math.max(0, hand) * 0.35;
      t.elbowL.x -= Math.max(0, -hand) * 0.35;
      t.neck.x += 0.03;
      t.wristR.x -= 0.22 + Math.max(0, hand) * 0.25;
      t.wristL.x -= 0.22 + Math.max(0, -hand) * 0.25;
      // wide lateral steps while shuffling
      t.thighR.y = 0.15 * Math.sin(phase) * loco;
      t.thighL.y = -0.15 * Math.sin(phase) * loco;
    }

    // Defensive reads -----------------------------------------------------
    if (this.contest && !this.jumping) {
      bodyY -= 0.055;
      t.kneeR.x = 0.62;
      t.kneeL.x = 0.62;
      t.thighR.x = -0.24;
      t.thighL.x = -0.24;
      t.torso.x = 0.13;
      t.spine.x += 0.04;
      t.shoulderR.x = -2.55;
      t.shoulderL.x = -2.55;
      t.shoulderR.z = 0.2;
      t.shoulderL.z = -0.2;
      t.elbowR.x = -0.25;
      t.elbowL.x = -0.25;
      t.wristR.x = -0.25;
      t.wristL.x = -0.25;
      t.head.x = -0.08;
    } else if (this.boxOut) {
      bodyY -= 0.14;
      t.thighR.x = -0.34;
      t.thighL.x = -0.34;
      t.thighR.z = 0.34;
      t.thighL.z = -0.34;
      t.kneeR.x = 0.56;
      t.kneeL.x = 0.56;
      t.torso.x = 0.22;
      t.torso.z = 0.05;
      t.spine.x += 0.08;
      t.shoulderR.x = -0.15;
      t.shoulderL.x = -0.15;
      t.shoulderR.z = 1.05;
      t.shoulderL.z = -1.05;
      t.elbowR.x = -0.55;
      t.elbowL.x = -0.55;
      t.head.x = 0.02;
    } else if (this.chargeStance) {
      bodyY -= 0.06;
      t.torso.x = -0.14;
      t.spine.x -= 0.07;
      t.thighR.x = -0.12;
      t.thighL.x = 0.08;
      t.kneeR.x = 0.38;
      t.kneeL.x = 0.42;
      t.shoulderR.x = -1.2;
      t.shoulderL.x = -1.2;
      t.shoulderR.z = 0.5;
      t.shoulderL.z = -0.5;
      t.elbowR.x = -1.5;
      t.elbowL.x = -1.5;
      t.head.x = 0.04;
    }

    // Dribble stance ------------------------------------------------------
    if (dribbling) {
      bodyY -= 0.08 + Math.abs(Math.sin(this.dribblePhase)) * 0.007;
      t.torso.x = 0.11 + speed * 0.01;
      t.kneeR.x = 0.34;
      t.kneeL.x = 0.34;
      t.thighR.x = -0.08;
      t.thighL.x = -0.04;
      t.shoulderR.z = 0.13;
      t.shoulderL.z = -0.13;
      const bounce = Math.sin(this.dribblePhase);
      const side = this.handleSide;
      const pump = 0.5 + 0.5 * Math.abs(bounce);
      // ball hand
      if (side > 0) {
        t.shoulderR.x = -0.28 - pump * 0.12;
        t.shoulderR.z = 0.34;
        t.elbowR.x = -0.55 - pump * 0.22;
        t.shoulderL.x = -0.52;
        t.shoulderL.z = -0.95;
        t.elbowL.x = -0.9;
      } else {
        t.shoulderL.x = -0.28 - pump * 0.12;
        t.shoulderL.z = -0.34;
        t.elbowL.x = -0.55 - pump * 0.22;
        t.shoulderR.x = -0.52;
        t.shoulderR.z = 0.95;
        t.elbowR.x = -0.9;
      }
      if (this.crossoverT > 0) {
        const k = this.crossoverT / 0.26;
        const snap = Math.sin(k * Math.PI);
        const behind = this.dribbleVariant === 'behind';
        const between = this.dribbleVariant === 'between';
        t.torso.y += snap * (behind ? -0.3 : 0.2);
        t.spine.y += snap * (behind ? -0.24 : 0.16);
        t.hips.y -= snap * (behind ? -0.08 : 0.14);
        t.head.y -= snap * 0.1;
        t.shoulderR.z += snap * 0.1 * side;
        t.shoulderL.z += snap * 0.1 * side;
        if (between) {
          t.kneeR.x += snap * 0.22;
          t.kneeL.x += snap * 0.22;
        }
        bodyY -= snap * (between ? 0.075 : 0.045);
      }
      t.hips.z += Math.sin(this.dribblePhase) * 0.018;
      t.spine.z += this.turnLean * 0.16;
      t.head.x = 0.05;
      t.head.z = Math.sin(this.time * 1.8 + this.number) * 0.025;
      t.neck.y += (side > 0 ? t.head.y : -t.head.y) * 0.2;
      const bounceWrist = Math.sin(this.dribblePhase) * 0.18;
      if (side > 0) t.wristR.x += -0.18 + bounceWrist;
      else t.wristL.x += -0.18 + bounceWrist;
      t.wristR.z += side > 0 ? 0.06 : 0;
      t.wristL.z -= side < 0 ? 0.06 : 0;
    }

    // Charge wind-up ------------------------------------------------------
    if (this.charging && !action) {
      const gather = clamp(this.time * 8, 0, 1);
      bodyY -= 0.02;
      t.shoulderR.x = lerp(-0.25, -1.62, gather);
      t.shoulderL.x = lerp(-0.25, -1.62, gather);
      t.shoulderR.z = 0.4;
      t.shoulderL.z = -0.4;
      t.elbowR.x = -1.5;
      t.elbowL.x = -1.5;
      t.kneeR.x = 0.3;
      t.kneeL.x = 0.3;
      t.torso.x = 0.09;
      t.head.x = -0.04;
    }

    // Actions -------------------------------------------------------------
    if (action) {
      const p = clamp(action.t / action.duration, 0, 1);
      if (action.type === 'shoot') {
        const kind = action.kind;
        const rel = action.release;
        const rp = clamp(action.t / rel, 0, 1);
        const ease = smoothstep(rp);
        const after = clamp((action.t - rel) / (action.duration - rel), 0, 1);
        const isFt = kind === 'freeThrow';
        const isDunk = kind === 'dunk';
        const isLayup = kind === 'layup';
        const isStep = kind === 'stepback';
        const isEuro = kind === 'eurostep';
        if (isFt) {
          bodyY -= 0.02;
          t.kneeR.x = 0.3 * (1 - ease) + 0.05;
          t.kneeL.x = 0.3 * (1 - ease) + 0.05;
          t.thighR.x = -0.1;
          t.thighL.x = -0.1;
        } else {
          const jump = Math.sin(Math.PI * clamp((action.t - 0.02) / (action.duration - 0.02), 0, 1));
          // If the player already left the floor on the charge press, the
          // shot animation adds only a small gather instead of a second jump.
          const airFactor = action.instant ? 0.08 : this.jumpY > 0.12 ? 0.3 : 1;
          bodyY += jump * (isDunk ? 1.0 : isLayup ? 0.78 : isEuro ? 0.72 : 0.65) * airFactor;
          if (isStep) {
            bodyY += jump * 0.38;
            t.torso.x -= 0.12 * ease;
            t.thighR.x = -0.45;
            t.thighL.x = 0.1;
          }
          if (isEuro) {
            bodyY += jump * 0.12;
            t.torso.z = 0.24;
            t.thighR.x = -0.85;
            t.thighL.x = 0.2;
            t.kneeR.x = 1.2;
          }
          const crouch = smoothstep(clamp(action.t / 0.22, 0, 1)) * (1 - smoothstep(clamp((action.t - 0.16) / 0.22, 0, 1)));
          bodyY -= crouch * 0.12;
          t.spine.x += crouch * 0.12;
          t.spine.y += (isStep ? -0.12 : isEuro ? 0.1 : 0.03) * ease;
          t.kneeR.x = lerp(0.75, 0.12, ease) + crouch * 0.2;
          t.kneeL.x = lerp(0.75, 0.12, ease) + crouch * 0.2;
          t.thighR.x = lerp(-0.28, -0.05, ease);
          t.thighL.x = lerp(-0.28, -0.18, ease);
          if (isDunk) {
            t.thighR.x = -0.5;
            t.thighL.x = -0.1;
            t.kneeR.x = 1.1;
            t.kneeL.x = 0.4;
          }
        }
        // arms rise from chest to over the head
        const armX = lerp(-0.2, -2.9, ease);
        t.shoulderR.x = armX;
        t.shoulderL.x = armX;
        t.shoulderR.z = lerp(0.55, 0.12, ease);
        t.shoulderL.z = lerp(-0.55, -0.12, ease);
        t.elbowR.x = lerp(-1.05, -0.1, ease);
        t.elbowL.x = lerp(-1.0, -0.1, ease);
        t.torso.x = lerp(0.12, -0.02, ease);
        t.spine.x += lerp(0.08, -0.035, ease);
        t.spine.y += 0.07 * Math.sin(rp * Math.PI);
        t.neck.x += 0.08 * (1 - ease);
        t.wristR.x += -0.18 - 0.55 * ease;
        t.wristL.x += -0.18 - 0.55 * ease;
        t.head.x = -0.12 * ease;
        if (after > 0) {
          // follow through / wrist snap / hanging legs
          t.shoulderR.x = -2.9;
          t.shoulderL.x = -2.9;
          t.shoulderR.z = 0.1;
          t.shoulderL.z = -0.1;
          t.elbowR.x = -0.08 - Math.sin(after * Math.PI) * 0.12;
          t.elbowL.x = -0.08 - Math.sin(after * Math.PI) * 0.12;
          t.wristR.x = -0.8 - Math.sin(after * Math.PI) * 0.24;
          t.wristL.x = -0.8 - Math.sin(after * Math.PI) * 0.24;
          t.ankleR.x = 0.25 * Math.sin(after * Math.PI);
          t.ankleL.x = 0.25 * Math.sin(after * Math.PI);
        }
        if (isLayup || isDunk || isEuro) {
          t.shoulderR.x = -2.6 - ease * 0.3;
          t.shoulderL.x = -0.5;
          t.shoulderL.z = -1.0;
          t.elbowR.x = -0.25;
          t.elbowL.x = -0.7;
          t.thighR.x = -0.9 * ease;
          t.kneeR.x = 1.4;
        }
        if (isStep) {
          t.shoulderR.x = lerp(-2.9, -2.96, after);
          t.shoulderL.x = lerp(-2.9, -2.96, after);
          t.elbowR.x = -0.08;
          t.elbowL.x = -0.08;
        }
      } else if (action.type === 'dunkHang') {
        const at = action.t;
        const lift = smoothstep(clamp(at / 0.2, 0, 1));
        const drop = smoothstep(clamp((at - 1.0) / 0.38, 0, 1));
        const bodyH = 0.62 * lift * (1 - drop);
        const sway = Math.sin(at * 3.6) * 0.045 * (1 - drop);
        bodyY += bodyH;
        // Two hands gripping the rim, torso and legs dangling.
        t.shoulderR.x = -2.94;
        t.shoulderL.x = -2.94;
        t.shoulderR.z = 0.28;
        t.shoulderL.z = -0.28;
        t.elbowR.x = -0.18;
        t.elbowL.x = -0.18;
        t.wristR.x = -0.72;
        t.wristL.x = -0.72;
        t.torso.x = 0.04;
        t.torso.z = sway;
        t.spine.z = -sway * 0.55;
        t.thighR.x = -0.16;
        t.thighL.x = 0.1;
        t.kneeR.x = 0.55;
        t.kneeL.x = 0.45;
        t.ankleR.x = 0.2 + Math.sin(at * 4) * 0.08;
        t.ankleL.x = 0.2 - Math.sin(at * 4) * 0.08;
        t.head.x = -0.16;
      } else if (action.type === 'pumpfake') {
        const up = smoothstep(clamp(action.t / 0.22, 0, 1));
        const settle = smoothstep(clamp((action.t - 0.30) / 0.25, 0, 1));
        const lift = up * (1 - settle);
        t.shoulderR.x = lerp(-0.2, -2.35, lift);
        t.shoulderL.x = lerp(-0.2, -2.35, lift);
        t.elbowR.x = lerp(-1.05, -0.35, lift);
        t.elbowL.x = lerp(-1.05, -0.35, lift);
        t.shoulderR.z = 0.25;
        t.shoulderL.z = -0.25;
        t.torso.x = 0.12 - lift * 0.1;
        t.kneeR.x = 0.35;
        t.kneeL.x = 0.35;
        t.head.x = -0.08 * lift;
        bodyY -= 0.03 * lift;
      } else if (action.type === 'pass') {
        const rp = clamp(action.t / action.release, 0, 1);
        t.spine.y += 0.12 * Math.sin(rp * Math.PI);
        t.spine.x += 0.05;
        const after = action.t > action.release;
        const push = smoothstep(rp);
        t.shoulderR.x = lerp(-0.3, -1.15, push);
        t.shoulderL.x = lerp(-0.3, -1.05, push);
        t.elbowR.x = lerp(-1.0, -0.2, push);
        t.elbowL.x = lerp(-1.0, -0.2, push);
        t.shoulderR.z = 0.2;
        t.shoulderL.z = -0.2;
        t.torso.x = 0.16 + push * 0.12;
        t.torso.y = after ? 0.12 : -0.1;
        t.neck.y += 0.1 * push;
        t.wristR.x = -0.2 - push * 0.7;
        t.wristL.x = -0.2 - push * 0.7;
        t.thighR.x = -0.15;
        t.thighL.x = 0.05;
      } else if (action.type === 'steal') {
        const rp = clamp(action.t / action.duration, 0, 1);
        t.spine.y -= 0.18 * Math.sin(rp * Math.PI);
        t.spine.x += 0.08;
        const swipe = Math.sin(rp * Math.PI);
        t.shoulderR.x = -0.4 - swipe * 1.0;
        t.shoulderR.z = 0.25 + swipe * 0.5;
        t.elbowR.x = -0.9 + swipe * 0.5;
        t.shoulderL.x = -0.3;
        t.shoulderL.z = -0.9;
        t.elbowL.x = -0.8;
        t.torso.y = -swipe * 0.3;
        t.torso.x = 0.18;
        t.neck.y -= swipe * 0.12;
        t.wristR.x -= swipe * 0.3;
        bodyY -= 0.06;
        t.kneeR.x = 0.55;
        t.kneeL.x = 0.45;
      } else if (action.type === 'jump') {
        t.spine.x += 0.05;
        t.neck.x += 0.04;
        t.wristR.x -= 0.25;
        t.wristL.x -= 0.25;
        t.shoulderR.x = -2.85;
        t.shoulderL.x = -2.85;
        t.shoulderR.z = 0.18;
        t.shoulderL.z = -0.18;
        t.elbowR.x = -0.15;
        t.elbowL.x = -0.15;
        t.thighR.x = -0.35;
        t.thighL.x = -0.25;
        t.kneeR.x = 0.55;
        t.kneeL.x = 0.5;
        t.head.x = -0.08;
      } else if (action.type === 'celebrate') {
        const bounce = Math.abs(Math.sin(action.t * 7));
        bodyY += bounce * 0.06;
        if (this.celebrationStyle === 1) {
          t.shoulderR.x = -1.15;
          t.shoulderL.x = -1.15;
          t.shoulderR.z = 0.45;
          t.shoulderL.z = -0.45;
          t.elbowR.x = -1.65;
          t.elbowL.x = -1.65;
          t.torso.x = 0.16;
          t.head.x = 0.04;
        } else if (this.celebrationStyle === 2) {
          t.shoulderR.x = -2.15;
          t.shoulderL.x = -2.15;
          t.shoulderR.z = 0.8;
          t.shoulderL.z = -0.8;
          t.elbowR.x = -1.25;
          t.elbowL.x = -1.25;
          t.head.x = -0.05;
        } else {
          t.shoulderR.x = -2.7;
          t.shoulderL.x = -2.7;
          t.shoulderR.z = 0.5;
          t.shoulderL.z = -0.5;
          t.elbowR.x = -0.4;
          t.elbowL.x = -0.4;
          t.head.x = -0.1;
        }
      } else if (action.type === 'foul') {
        t.shoulderR.x = -2.4;
        t.shoulderL.x = -2.4;
        t.elbowR.x = -0.5;
        t.elbowL.x = -0.5;
        t.head.x = -0.2;
        bodyY -= 0.05;
      }
    }

    // Tiny overlapping motion keeps joints from freezing between cycles.
    const idleBreath = Math.sin(this.time * 1.7 + this.number * 0.8);
    t.head.x += idleBreath * 0.006;
    t.shoulderR.z += idleBreath * 0.006;
    t.shoulderL.z -= idleBreath * 0.006;

    // jump offset + a short landing dip
    bodyY += this.jumpY;
    if (this.landTimer > 0) {
      const p = 1 - this.landTimer / 0.2;
      bodyY -= Math.sin(p * Math.PI) * 0.055;
      t.kneeR.x += Math.sin(p * Math.PI) * 0.35;
      t.kneeL.x += Math.sin(p * Math.PI) * 0.3;
      t.spine.x += Math.sin(p * Math.PI) * 0.1;
    }
    this.bodyTargetY = bodyY;
    this.hipsTargetY = 0.99;
  }

  applyPose(dt) {
    this.landTimer = Math.max(0, this.landTimer - dt);
    for (const key in this.j) {
      const joint = this.j[key];
      const t = this.targets[key];
      const isCore = key === 'hips' || key === 'spine' || key === 'torso';
      // The torso/spine lag a touch behind the limbs, creating natural drag
      // instead of every joint arriving on exactly the same frame.
      const lambda = this.action
        ? isCore
          ? 20
          : 29
        : isCore
          ? 17
          : key === 'head'
            ? 20
            : 25;
      const k = 1 - Math.exp(-lambda * dt);
      joint.rotation.x += (t.x - joint.rotation.x) * k;
      joint.rotation.y += (t.y - joint.rotation.y) * k;
      joint.rotation.z += (t.z - joint.rotation.z) * k;
    }
    this.body.position.y += (this.bodyTargetY - this.body.position.y) * (1 - Math.exp(-18 * dt));
  }

  // -------------------------------------------------------------------------
  // Ball anchor positions (called by Game after player update)
  // -------------------------------------------------------------------------
  localToWorld(lx, ly, lz, out) {
    const c = Math.cos(this.facing);
    const s = Math.sin(this.facing);
    out.set(
      this.pos.x + lx * c + lz * s,
      ly + this.body.position.y,
      this.pos.z - lx * s + lz * c
    );
    return out;
  }

  getDribbleBallPosition(out) {
    const side = this.handleSide;
    const cross = this.crossoverT > 0 ? Math.sin((1 - this.crossoverT / 0.26) * Math.PI) : 0;
    const localX = side * 0.31;
    let localZ = 0.24 + Math.min(0.18, this.speed * 0.018);
    if (this.dribbleVariant === 'behind') localZ -= cross * 0.5;
    else if (this.dribbleVariant === 'between') localZ -= cross * 0.13;
    const bounce = Math.abs(Math.sin(this.dribblePhase));
    const y =
      0.13 +
      bounce * (0.62 + Math.min(0.16, this.speed * 0.02)) +
      cross * (this.dribbleVariant === 'between' ? 0.04 : 0.14);
    this.localToWorld(localX, y, localZ, out);
    return out;
  }

  getHeldBallPosition(out) {
    if (this.charging) {
      // Hold the ball between both hands in the shooting pocket.
      const a = new THREE.Vector3();
      const b = new THREE.Vector3();
      this.armL.anchor.getWorldPosition(a);
      this.armR.anchor.getWorldPosition(b);
      out.copy(a).lerp(b, 0.5);
      out.y += 0.03;
      return out;
    }
    if (this.action?.type === 'shoot') {
      const kind = this.action.kind;
      const rp = clamp(this.action.t / this.action.release, 0, 1);
      const ease = smoothstep(rp);
      const chest = this.localToWorld(0, 1.34, 0.22, new THREE.Vector3());
      const handPos = new THREE.Vector3();
      this.armR.anchor.getWorldPosition(handPos);
      if (kind === 'layup' || kind === 'dunk') {
        out.copy(handPos).add(new THREE.Vector3(0, 0.02, 0));
        return out;
      }
      out.copy(chest).lerp(handPos, ease);
      return out;
    }
    if (this.action?.type === 'pumpfake') {
      const rp = clamp(this.action.t / 0.28, 0, 1);
      const chest = this.localToWorld(0, 1.34, 0.22, new THREE.Vector3());
      const handPos = new THREE.Vector3();
      this.armR.anchor.getWorldPosition(handPos);
      return out.copy(chest).lerp(handPos, smoothstep(rp) * 0.85);
    }
    if (this.action?.type === 'pass') {
      return this.localToWorld(0.0, 1.3, 0.3, out);
    }
    if (this.action?.type === 'jump' || this.action?.type === 'celebrate') {
      const h = new THREE.Vector3();
      this.armR.anchor.getWorldPosition(h);
      out.copy(h);
      return out;
    }
    return this.localToWorld(0, 1.3, 0.24, out);
  }

  getChestPosition(out) {
    return this.localToWorld(0, 1.35, 0.1, out);
  }

  getHandPosition(out) {
    this.armR.anchor.getWorldPosition(out);
    return out;
  }

  // For pass targeting / AI
  getGroundPosition(out = new THREE.Vector3()) {
    return out.set(this.pos.x, 0, this.pos.z);
  }
}
