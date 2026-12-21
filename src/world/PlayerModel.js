// Realistic free basketball player mesh ("Basketball Player" by vinish.dev,
// CC BY 4.0). The visual mesh is skinned to a 17-bone skeleton; the existing
// procedural rig remains the gameplay/animation rig and its joint rotation
// deltas are mirrored onto this skeleton every frame.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';

const MODEL_URL = '/assets/models/basketball-player.glb';
const _qRoot = new THREE.Quaternion();
const _qInv = new THREE.Quaternion();
const _qDelta = new THREE.Quaternion();
const _qGroup = new THREE.Quaternion();
const _qParent = new THREE.Quaternion();
const _qDesired = new THREE.Quaternion();
const _qAlign = new THREE.Quaternion();
const _posA = new THREE.Vector3();
const _posB = new THREE.Vector3();

export async function loadPlayerModel() {
  const gltf = await new GLTFLoader().loadAsync(MODEL_URL);
  return { base: gltf.scene, clips: gltf.animations || [] };
}

export class PlayerVisual {
  constructor(system, player) {
    this.player = player;
    this.clips = system.clips || [];
    this.model = cloneSkeleton(system.base);
    this.mixer = new THREE.AnimationMixer(this.model);
    this.nativeActions = {};
    this.nativeKey = null;
    this.nativeActive = false;
    this.materials = {};
    this.kit = null;
    this.meshes = [];
    this.bones = {};
    this.restQ = {};
    this.restP = {};
    this.sourceMap = {};
    this.parentNames = {};

    this.model.traverse((o) => {
      if (o.isBone) {
        this.bones[o.name] = o;
        this.restQ[o.name] = o.getWorldQuaternion(new THREE.Quaternion());
        this.restP[o.name] = o.getWorldPosition(new THREE.Vector3());
      }
    });
    const armature = this.model.getObjectByName('Armature');
    this.armatureRestQ = armature
      ? armature.getWorldQuaternion(new THREE.Quaternion())
      : new THREE.Quaternion();

    this.model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
      o.frustumCulled = false;
      const source = Array.isArray(o.material) ? o.material : [o.material];
      const cloned = source.map((m) => {
        const copy = m.clone();
        copy.name = m.name;
        this.materials[m.name] = copy;
        if (m.name === 'Ball_Orange' || m.name === 'Seam_Black') {
          copy.visible = false;
          copy.transparent = true;
          copy.opacity = 0;
          copy.colorWrite = false;
          copy.depthWrite = false;
        }
        return copy;
      });
      o.material = Array.isArray(o.material) ? cloned : cloned[0];
      this.meshes.push(o);
    });

    // Model is 1.99m tall; target the same visual height as the game's 1.95m
    // reference player. The player's own heightScale is applied by Player.root.
    this.model.scale.setScalar(0.94);
    this.model.position.y = 0;
    player.root.add(this.model);
    player.body.visible = false;

    this.setAppearance();
    this.buildBoneMap();
    this.update();
  }

  setAppearance() {
    const p = this.player;
    const mat = this.materials;
    if (mat.Skin_5 && p.skinColor != null) mat.Skin_5.color.setHex(p.skinColor);
    if (mat.Hair_Black && p.hairTone != null) mat.Hair_Black.color.setHex(p.hairTone);
    const kit = this.kit || { jersey: p.team.jersey, shorts: p.team.shorts, trim: p.team.trim };
    if (mat.Kit_Purple) mat.Kit_Purple.color.setHex(kit.jersey);
    if (mat.Kit_Gold) mat.Kit_Gold.color.setHex(kit.trim);
    if (mat.Band_White) mat.Band_White.color.setHex(kit.trim);
    if (mat.Sock_White) mat.Sock_White.color.setHex(0xf3f5f9);
    const shoe = p.shoeColor != null ? p.shoeColor : 0xf0f2f6;
    if (mat.Sneaker_White) mat.Sneaker_White.color.setHex(shoe);
    if (mat.Sole_White) mat.Sole_White.color.setHex(shoe);
    if (mat.Sole_Black) mat.Sole_Black.color.setHex(0x0d1015);
  }

  setKit(kit, shoeColor) {
    if (kit) this.kit = kit;
    this.player.shoeColor = shoeColor ?? this.player.shoeColor;
    this.setAppearance();
  }

  buildBoneMap() {
    const p = this.player;
    const m = {
      Hips: p.hips,
      Spine: p.spine,
      Chest: p.torso,
      Neck: p.neck,
      Head: p.headGroup,
    };
    if (this.model.getObjectByName('Hips')) {
      this.parentNames = {
        Hips: 'Armature',
        Spine: 'Hips',
        Chest: 'Spine',
        Neck: 'Chest',
        Head: 'Neck',
      };
    }
    const centerX = this.restP.Hips?.x ?? 0;
    this.sideSources = {};
    for (const side of ['L', 'R']) {
      const upper = 'UpperArm_' + side;
      const sourceArm =
        (this.restP[upper]?.x ?? centerX) > centerX ? p.armR : p.armL;
      m[upper] = sourceArm.shoulder;
      m['LowerArm_' + side] = sourceArm.elbow;
      m['Hand_' + side] = sourceArm.hand;
      this.parentNames[upper] = 'Chest';
      this.parentNames['LowerArm_' + side] = upper;
      this.parentNames['Hand_' + side] = 'LowerArm_' + side;

      this.sideSources[side] = { arm: sourceArm, leg: null };
      const upperLeg = 'UpperLeg_' + side;
      const sourceLeg =
        (this.restP[upperLeg]?.x ?? centerX) > centerX ? p.legR : p.legL;
      this.sideSources[side].leg = sourceLeg;
      m[upperLeg] = sourceLeg.hip;
      m['LowerLeg_' + side] = sourceLeg.knee;
      m['Foot_' + side] = sourceLeg.ankle;
      this.parentNames[upperLeg] = 'Hips';
      this.parentNames['LowerLeg_' + side] = upperLeg;
      this.parentNames['Foot_' + side] = 'LowerLeg_' + side;
    }
    this.sourceMap = m;
    // Limb bones need rest-pose correction because the realistic model rests
    // in an A-pose while the procedural source rests with arms down. Align
    // each limb's child direction instead of copying raw local rotations.
    this.limbBones = [];
    for (const side of ['L', 'R']) {
      const armSource = this.sideSources[side].arm;
      const legSource = this.sideSources[side].leg;
      this.limbBones.push(
        { target: 'UpperArm_' + side, child: 'LowerArm_' + side, group: armSource?.shoulder, childGroup: armSource?.elbow },
        { target: 'LowerArm_' + side, child: 'Hand_' + side, group: armSource?.elbow, childGroup: armSource?.hand },
        { target: 'UpperLeg_' + side, child: 'LowerLeg_' + side, group: legSource?.hip, childGroup: legSource?.knee },
        { target: 'LowerLeg_' + side, child: 'Foot_' + side, group: legSource?.knee, childGroup: legSource?.ankle }
      );
    }
    for (const item of this.limbBones) {
      if (!item.group || !item.childGroup) continue;
      item.restDir = this.restP[item.child]
        ? this.restP[item.child].clone().sub(this.restP[item.target]).normalize()
        : new THREE.Vector3(0, -1, 0);
    }
  }

  nativeClipFor(speed) {
    if (speed > 3.1) return 'Run';
    if (speed > 0.55) return 'Walk';
    return 'Idle';
  }

  updateNative(game, dt) {
    const p = this.player;
    const key = this.nativeClipFor(p.speed);
    if (!this.nativeActions[key]) {
      const clip = this.clips.find((c) => c.name === key || c.name.endsWith(key));
      if (!clip) return false;
      const action = this.mixer.clipAction(clip);
      action.setLoop(THREE.LoopRepeat, Infinity);
      this.nativeActions[key] = action;
    }
    const action = this.nativeActions[key];
    if (this.nativeKey !== key) {
      const prev = this.nativeKey ? this.nativeActions[this.nativeKey] : null;
      action.reset();
      action.play();
      if (prev) action.crossFadeFrom(prev, 0.18, false);
      this.nativeKey = key;
    }
    action.timeScale =
      key === 'Run' ? Math.min(1.5, 0.65 + p.speed / 5.5) : key === 'Walk' ? Math.min(1.4, 0.65 + p.speed / 2.8) : 1;
    this.model.position.y = 0;
    this.mixer.update(dt);
    this.model.updateMatrixWorld(true);
    this.nativeActive = true;
    return true;
  }

  update(game, dt = 0.016) {
    const p = this.player;
    if (!p.root) return;
    const native = game && game.state === 'live' && !p.hasBall && !p.action && p.state === 'idle';
    if (native) {
      if (!this.nativeActive) {
        this.mixer.stopAllAction();
        this.nativeKey = null;
        this.nativeActive = true;
      }
      if (this.updateNative(game, dt)) return;
    }
    if (this.nativeActive) {
      this.mixer.stopAllAction();
      this.nativeActive = false;
      this.nativeKey = null;
    }
    this.updateManual();
  }

  updateManual() {
    const p = this.player;
    if (!p.root) return;
    if (this.model.parent !== p.root) return;
    this.model.position.y = p.body.position.y;
    p.root.updateWorldMatrix(true, true);
    p.root.getWorldQuaternion(_qRoot);
    _qInv.copy(_qRoot).invert();

    // Delta from each procedural joint's rest orientation (identity at the
    // model's A-pose) to its current root-local orientation.
    const desired = {};
    for (const [targetName, group] of Object.entries(this.sourceMap)) {
      if (!group || !this.restQ[targetName]) continue;
      group.getWorldQuaternion(_qGroup).premultiply(_qInv);
      desired[targetName] = _qGroup.clone().multiply(this.restQ[targetName]);
    }
    for (const item of this.limbBones) {
      if (!item.group || !item.childGroup || !item.restDir) continue;
      _posA.set(0, 0, 0);
      _posB.set(0, 0, 0);
      item.group.getWorldPosition(_posA);
      item.childGroup.getWorldPosition(_posB);
      _posB.sub(_posA).applyQuaternion(_qInv).normalize();
      _qAlign.setFromUnitVectors(item.restDir, _posB);
      desired[item.target] = _qAlign.clone().multiply(this.restQ[item.target]);
    }

    // Root of the target skeleton (Armature) is never rotated.
    for (const [targetName, qWant] of Object.entries(desired)) {
      const bone = this.bones[targetName];
      if (!bone) continue;
      const parentName = bone.parent?.name;
      if (parentName && desired[parentName]) {
        _qParent.copy(desired[parentName]);
      } else if (parentName === 'Armature') {
        _qParent.copy(this.armatureRestQ);
      } else {
        _qParent.copy(this.restQ[parentName] || this.armatureRestQ);
      }
      _qParent.invert();
      bone.quaternion.copy(_qParent).multiply(qWant);
    }

    this.model.updateMatrixWorld(true);
  }

  dispose() {
    this.mixer?.stopAllAction();
    this.mixer?.uncacheRoot(this.model);
    this.model.parent?.remove(this.model);
    for (const m of Object.values(this.materials)) {
      m.dispose?.();
    }
    this.model.traverse((o) => {
      if (o.isMesh) o.geometry?.dispose?.();
    });
  }
}
