// CMU Graphics Lab mocap clips, retargeted onto the procedural player rig.
//
// The gameplay character remains the procedural CourtStorm player (so kits,
// numbers, cloth, ball anchors and all existing game logic stay intact). A
// tiny 31-joint CMU skeleton is sampled in the background and its joint
// directions are applied to the procedural limbs. This keeps the real mocap
// motion while avoiding a second skinned character per player.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clamp } from '../utils/math.js';

const ASSET_ROOT = '/assets/mocap/skeleton/';

export const MOCAP_FILES = {
  idle: '140_07-idle_skeleton.glb',
  walk: '06_01-walk_skeleton.glb',
  run: '102_10-runningnoball_skeleton.glb',
  dribble: '06_04-basketball-forward-dribble_skeleton.glb',
  dribbleBack: '06_06-basketball-backward-dribble_skeleton.glb',
  defense: '102_22-defensivestraightnostop_skeleton.glb',
  shoot: '124_05-basketball-jump-shot_skeleton.glb',
  layup: '124_06-basketball-lay-up_skeleton.glb',
};

export class MocapSystem {
  constructor(base, clips) {
    this.base = base;
    this.clips = clips;
  }
}

export async function loadMocapSystem(onProgress = null) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const entries = Object.entries(MOCAP_FILES);
  let done = 0;
  const loaded = await Promise.all(
    entries.map(async ([key, file]) => {
      const gltf = await loader.loadAsync(ASSET_ROOT + file);
      done++;
      onProgress?.(done / entries.length);
      return [key, gltf];
    })
  );
  const base = loaded[0][1].scene;
  const clips = {};
  for (const [key, gltf] of loaded) {
    const clip = gltf.animations?.[0];
    if (clip) clips[key] = clip;
  }
  return new MocapSystem(base, clips);
}

const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _qInv = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _basis = new THREE.Matrix4();
const _down = new THREE.Vector3(0, -1, 0);
const _posA = new THREE.Vector3();
const _posB = new THREE.Vector3();

export class MocapRig {
  constructor(system, player) {
    this.system = system;
    this.player = player;
    this.root = system.base.clone(true);
    this.mixer = new THREE.AnimationMixer(this.root);
    this.action = null;
    this.currentKey = null;
    this.clock = 0;
    this.weight = 0;
    this.bones = {};
    this.root.traverse((o) => {
      if (o.isBone) this.bones[o.name] = o;
    });
    this.phase = (player.number ?? 1) * 0.17 + (player.index ?? 0) * 0.23;
    this.root.updateMatrixWorld(true);
  }

  setClip(key, time) {
    const clip = this.system.clips[key];
    if (!clip) return false;
    if (this.currentKey !== key) {
      this.mixer.stopAllAction();
      this.action = this.mixer.clipAction(clip);
      this.action.reset();
      this.action.setLoop(THREE.LoopRepeat, Infinity);
      this.action.play();
      this.currentKey = key;
      this.weight = Math.min(this.weight, 0.55);
    }
    if (!this.action) return false;
    if (time == null) {
      this.clock += 0.016;
      const t = this.clock % clip.duration;
      this.action.time = t;
    } else {
      this.action.time = clamp(time, 0, clip.duration - 0.001);
    }
    this.mixer.update(0);
    this.root.updateMatrixWorld(true);
    return true;
  }

  localDir(from, to, out) {
    const a = this.bones[from];
    const b = this.bones[to];
    if (!a || !b) return out.set(0, -1, 0);
    a.getWorldPosition(_posA);
    b.getWorldPosition(_posB);
    out.copy(_posB).sub(_posA).applyQuaternion(this.rootInv).normalize();
    return out;
  }

  localPoint(name, out) {
    const b = this.bones[name];
    if (!b) return out.set(0, 0, 0);
    b.getWorldPosition(out);
    out.applyQuaternion(this.rootInv);
    return out;
  }

  sample() {
    const rootBone = this.bones.root;
    rootBone.getWorldPosition(_posA);
    rootBone.getWorldQuaternion(_q);
    this.rootY = _posA.y;
    this.rootInv = this.rootInv || new THREE.Quaternion();
    this.rootInv.copy(_q).invert();
    const b = this.bones;
    // Source left is +X, same side as the target's armR/legR in its local
    // frame. The target player root already carries the game facing.
    return {
      shoulderR: this.localDir('lhumerus', 'lradius', new THREE.Vector3()),
      elbowR: this.localDir('lradius', 'lwrist', new THREE.Vector3()),
      wristR: this.localDir('lwrist', 'lhand', new THREE.Vector3()),
      shoulderL: this.localDir('rhumerus', 'rradius', new THREE.Vector3()),
      elbowL: this.localDir('rradius', 'rwrist', new THREE.Vector3()),
      wristL: this.localDir('rwrist', 'rhand', new THREE.Vector3()),
      hipR: this.localDir('lfemur', 'ltibia', new THREE.Vector3()),
      kneeR: this.localDir('ltibia', 'lfoot', new THREE.Vector3()),
      ankleR: this.localDir('lfoot', 'ltoes', new THREE.Vector3()),
      hipL: this.localDir('rfemur', 'rtibia', new THREE.Vector3()),
      kneeL: this.localDir('rtibia', 'rfoot', new THREE.Vector3()),
      ankleL: this.localDir('rfoot', 'rtoes', new THREE.Vector3()),
      torso: new THREE.Quaternion(),
    };
  }

  computeTorso() {
    const lh = this.localPoint('lhumerus', new THREE.Vector3());
    const rh = this.localPoint('rhumerus', new THREE.Vector3());
    const lb = this.localPoint('lowerback', new THREE.Vector3());
    const th = this.localPoint('thorax', new THREE.Vector3());
    _x.copy(lh).sub(rh);
    if (_x.lengthSq() < 1e-6) _x.set(1, 0, 0);
    _x.normalize();
    _y.copy(th).sub(lb);
    if (_y.lengthSq() < 1e-6) _y.set(0, 1, 0);
    _y.normalize();
    _z.copy(_x).cross(_y);
    if (_z.lengthSq() < 1e-6) _z.set(0, 0, 1);
    _z.normalize();
    _y.copy(_z).cross(_x).normalize();
    _basis.makeBasis(_x, _y, _z);
    return new THREE.Quaternion().setFromRotationMatrix(_basis);
  }

  choose(player, game) {
    if (!game || game.state !== 'live') return null;
    const action = player.action;
    const speed = player.speed;
    if (action) {
      if (action.type !== 'shoot') return null;
      if (action.kind === 'dunk' || action.kind === 'freeThrow') return null;
      const p = clamp(action.t / action.duration, 0, 1);
      if (action.kind === 'layup' || action.kind === 'eurostep') {
        return { key: 'layup', time: 2.9 + p * 1.15, bodyFromSource: false };
      }
      // Keep the jump-shot follow-through at its high release pose. A charged
      // release starts the action at its release frame; uncharged AI shots
      // ramp up to it. This avoids an early one-arm drop while still airborne.
      const pRelease = action.instant ? 0.51 : action.release / Math.max(0.001, action.duration);
      const end = 3.65;
      const targetAtRelease = 3.41;
      const start = targetAtRelease - ((end - targetAtRelease) * pRelease) / Math.max(0.001, 1 - pRelease);
      return { key: 'shoot', time: start + p * (end - start), bodyFromSource: false };
    }
    // The charge/gather pose stays procedural: it is timed to the green-window
    // jump and keeps the ball in a normal shooting pocket. Mocap takes over at
    // release for the real jump-shot follow-through.
    if (player.charging && game.charge?.player === player) return null;
    if (player.hasBall && player.state === 'dribble') {
      const forward = player.vel.x * Math.sin(player.facing) + player.vel.z * Math.cos(player.facing);
      return {
        key: forward < -0.7 ? 'dribbleBack' : 'dribble',
        rate: clamp(0.65 + speed * 0.1, 0.65, 1.4),
        bodyFromSource: true,
      };
    }
    if (player.state === 'defense') {
      return {
        key: 'defense',
        rate: clamp(0.82 + speed * 0.09, 0.82, 1.4),
        bodyFromSource: true,
      };
    }
    if (speed > 3.2) return { key: 'run', rate: clamp(speed / 4.4, 0.7, 1.5), bodyFromSource: true };
    if (speed > 0.7) return { key: 'walk', rate: clamp(0.75 + speed * 0.11, 0.75, 1.4), bodyFromSource: true };
    return { key: 'idle', rate: 1, bodyFromSource: true };
  }

  apply(player, pose, torsoQ, weight, bodyOffset, armMocap = true, torsoMocap = true) {
    const rootQ = player.root.getWorldQuaternion(new THREE.Quaternion());
    if (torsoMocap) {
      player.hips.quaternion.slerp(_q2.identity(), weight);
      player.spine.quaternion.slerp(torsoQ, weight);
      player.torso.quaternion.slerp(_q2.identity(), weight);
      player.root.updateWorldMatrix(true, true);
    }

    const applyDir = (group, dir, w) => {
      const parentQ = group.parent.getWorldQuaternion(new THREE.Quaternion());
      _v.copy(dir).applyQuaternion(rootQ).applyQuaternion(_qInv.copy(parentQ).invert()).normalize();
      _q.setFromUnitVectors(_down, _v);
      group.quaternion.slerp(_q, w);
      group.updateWorldMatrix(true, true);
    };

    if (armMocap) {
      applyDir(player.armR.shoulder, pose.shoulderR, weight);
      applyDir(player.armR.elbow, pose.elbowR, weight);
      applyDir(player.armR.hand, pose.wristR, weight);
      applyDir(player.armL.shoulder, pose.shoulderL, weight);
      applyDir(player.armL.elbow, pose.elbowL, weight);
      applyDir(player.armL.hand, pose.wristL, weight);
    }

    applyDir(player.legR.hip, pose.hipR, weight);
    applyDir(player.legR.knee, pose.kneeR, weight);
    applyDir(player.legR.ankle, pose.ankleR, weight);
    applyDir(player.legL.hip, pose.hipL, weight);
    applyDir(player.legL.knee, pose.kneeL, weight);
    applyDir(player.legL.ankle, pose.ankleL, weight);

    if (bodyOffset != null) {
      // Follow the mocap character's vertical bob/crouch while keeping the
      // procedural jump (charge jump, shot, layup) intact.
      const current = player.body.position.y;
      const next = current + (bodyOffset - current) * Math.min(1, 0.22);
      player.body.position.y = next;
      player.bodyTargetY = bodyOffset;
    }
    player.root.updateWorldMatrix(true, true);
  }

  update(player, game, dt) {
    const choice = this.choose(player, game);
    if (!choice) {
      this.weight = Math.max(0, this.weight - dt * 8);
      return false;
    }
    if (choice.time == null) {
      // Advance the loop clock with the clip's cadence.
      const clip = this.system.clips[choice.key];
      if (this.currentKey !== choice.key) {
        this.clock = this.phase;
      } else {
        this.clock += dt * (choice.rate ?? 1);
      }
      this.setClip(choice.key, this.clock % Math.max(0.01, clip.duration));
    } else {
      this.setClip(choice.key, choice.time);
    }
    const pose = this.sample();
    const torsoQ = this.computeTorso();
    this.weight = Math.min(1, this.weight + dt * 10);
    let bodyOffset = null;
    if (choice.bodyFromSource) {
      bodyOffset = clamp(this.rootY - 1.0, -0.32, 0.2);
    }
    // Jumpshots keep the procedural two-hand shooting arms for a cleaner
    // release/follow-through silhouette; mocap still drives torso and legs.
    const fullShot = choice.key !== 'shoot';
    this.apply(player, pose, torsoQ, this.weight, bodyOffset, fullShot, fullShot);
    player.mocapActive = true;
    return true;
  }

  dispose() {
    this.mixer?.stopAllAction();
    this.mixer?.uncacheRoot(this.root);
    this.root = null;
    this.bones = {};
  }
}
