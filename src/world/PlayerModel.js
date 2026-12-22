// Anime-style players: the CC0 VRoid sample avatar Vivi (AvatarSample_E).
// It is a VRM 0.x humanoid avatar. The game's procedural rig stays as the
// animation brain and its joint deltas/directions are mirrored onto the VRM
// raw skeleton; no second animation mixer is needed.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';

const MODEL_URL = '/assets/models/vivi.vrm';

const _qRoot = new THREE.Quaternion();
const _qInv = new THREE.Quaternion();
const _qGroup = new THREE.Quaternion();
const _qParent = new THREE.Quaternion();
const _qAlign = new THREE.Quaternion();
const _posA = new THREE.Vector3();
const _posB = new THREE.Vector3();

// A flat white multiply texture lets MToon's litFactor show the team's real
// uniform colour instead of multiplying it into an already-coloured outfit.
const WHITE_TEX = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
WHITE_TEX.needsUpdate = true;

export async function loadPlayerModel() {
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await loader.loadAsync(MODEL_URL);
  const vrm = gltf.userData.vrm;
  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  VRMUtils.combineSkeletons(gltf.scene);
  VRMUtils.rotateVRM0(vrm);
  const scene = vrm.scene;
  // We drive the raw skeleton directly, so VRM's spring-collider and
  // expression helper nodes are unnecessary. They also contain custom
  // updateWorldMatrix hooks that do not survive SkeletonUtils.clone.
  const helpers = [];
  scene.traverse((o) => {
    // Structural checks survive production minification (class names do not).
    if ((o.colliderMatrix && o.shape) || o.expressionName) helpers.push(o);
  });
  for (const o of helpers) o.parent?.remove(o);
  scene.updateMatrixWorld(true);
  const human = {};
  for (const boneName of [
    'hips',
    'spine',
    'chest',
    'upperChest',
    'neck',
    'head',
    'leftShoulder',
    'rightShoulder',
    'leftUpperArm',
    'leftLowerArm',
    'leftHand',
    'rightUpperArm',
    'rightLowerArm',
    'rightHand',
    'leftUpperLeg',
    'leftLowerLeg',
    'leftFoot',
    'rightUpperLeg',
    'rightLowerLeg',
    'rightFoot',
  ]) {
    const b = vrm.humanoid?.getRawBoneNode(boneName);
    if (b) human[boneName] = b.name;
  }
  const box = new THREE.Box3().setFromObject(scene);
  const height = Math.max(0.5, box.max.y - box.min.y);
  const data = { scene, human, height };
  return { home: data, away: data };
}

export class PlayerVisual {
  constructor(source, player) {
    this.source = source;
    this.player = player;
    this.model = cloneSkeleton(source.scene);
    this.materials = {};
    this.clothMaterials = [];
    this.bones = {};
    this.restQ = {};
    this.restP = {};
    this.sourceMap = {};
    this.limbBones = [];
    this.kit = null;

    this.model.traverse((o) => {
      if (o.isBone) {
        this.bones[o.name] = o;
      }
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
      o.frustumCulled = false;
      const sourceMats = Array.isArray(o.material) ? o.material : [o.material];
      const cloned = sourceMats.map((m) => {
        const copy = m.clone();
        copy.name = m.name;
        // Share textures, but let every player own its uniform/shoe colours.
        this.materials[m.name] = copy;
        return copy;
      });
      o.material = Array.isArray(o.material) ? cloned : cloned[0];
    });

    this.source.height = this.source.height || 1.6;
    const s = 1.86 / this.source.height;
    this.model.scale.setScalar(s);
    this.model.position.y = 0;
    player.root.add(this.model);
    player.body.visible = false;

    this.buildBoneMap();
    this.setAppearance();
    this.update();
  }

  rawName(key) {
    return this.source.human[key];
  }

  buildBoneMap() {
    const p = this.player;
    const raw = (key) => this.rawName(key);
    const map = {};
    const add = (key, group) => {
      const name = raw(key);
      if (name && this.bones[name]) map[name] = group;
    };
    add('hips', p.hips);
    add('spine', p.spine);
    add('chest', p.torso);
    add('upperChest', p.torso);
    add('neck', p.neck);
    add('head', p.headGroup);
    add('leftShoulder', p.torso);
    add('rightShoulder', p.torso);

    const centerX = this.bones[raw('hips')]?.position.x || 0;
    const hipNode = this.bones[raw('hips')];
    const hipWorld = new THREE.Vector3();
    if (hipNode) hipNode.getWorldPosition(hipWorld);
    const hipX = hipWorld.x || centerX;
    this.sideSources = {};
    for (const [key, sideName] of [
      ['left', 'L'],
      ['right', 'R'],
    ]) {
      const upper = this.bones[raw(key + 'UpperArm')];
      const upperPos = new THREE.Vector3();
      upper?.getWorldPosition(upperPos);
      const sourceArm = upperPos.x > hipX ? p.armR : p.armL;
      const legNode = this.bones[raw(key + 'UpperLeg')];
      const legPos = new THREE.Vector3();
      legNode?.getWorldPosition(legPos);
      const sourceLeg = legPos.x > hipX ? p.legR : p.legL;
      this.sideSources[sideName] = { arm: sourceArm, leg: sourceLeg };
      add(key + 'UpperArm', sourceArm.shoulder);
      add(key + 'LowerArm', sourceArm.elbow);
      add(key + 'Hand', sourceArm.hand);
      add(key + 'UpperLeg', sourceLeg.hip);
      add(key + 'LowerLeg', sourceLeg.knee);
      add(key + 'Foot', sourceLeg.ankle);
    }
    this.sourceMap = map;

    this.model.updateMatrixWorld(true);
    for (const name of Object.keys(this.bones)) {
      const b = this.bones[name];
      this.restQ[name] = b.getWorldQuaternion(new THREE.Quaternion());
      this.restP[name] = b.getWorldPosition(new THREE.Vector3());
    }

    // Rest-pose-corrected limb targets. VRM raw skeletons rest in a T-pose;
    // the procedural rig rests with arms down, so aligning limb child
    // directions avoids an A/T-pose offset.
    for (const sideName of ['L', 'R']) {
      const src = this.sideSources[sideName];
      const prefix = sideName === 'L' ? 'left' : 'right';
      const items = [
        { target: raw(prefix + 'UpperArm'), child: raw(prefix + 'LowerArm'), group: src.arm.shoulder, childGroup: src.arm.elbow },
        { target: raw(prefix + 'LowerArm'), child: raw(prefix + 'Hand'), group: src.arm.elbow, childGroup: src.arm.hand },
        { target: raw(prefix + 'UpperLeg'), child: raw(prefix + 'LowerLeg'), group: src.leg.hip, childGroup: src.leg.knee },
        { target: raw(prefix + 'LowerLeg'), child: raw(prefix + 'Foot'), group: src.leg.knee, childGroup: src.leg.ankle },
      ];
      for (const item of items) {
        if (!item.target || !item.child || !this.restP[item.target] || !this.restP[item.child]) continue;
        item.restDir = this.restP[item.child].clone().sub(this.restP[item.target]).normalize();
        this.limbBones.push(item);
      }
    }
  }

  paint(m, hex, flatten = false) {
    if (!m) return;
    m.color?.setHex?.(hex);
    // MToon stores its visible material colour in these uniforms.
    m.uniforms?.litFactor?.value?.setHex?.(hex);
    if (flatten) {
      // Remove the source outfit's green/white pattern from the multiply
      // slot, so red and cyan kits read as actual team colours in-game.
      if (m.uniforms?.map) m.uniforms.map.value = WHITE_TEX;
      if ('map' in m) m.map = WHITE_TEX;
    }
  }

  setAppearance() {
    const mat = this.materials;
    const p = this.player;
    const kit = this.kit || { jersey: p.team.jersey, shorts: p.team.shorts, trim: p.team.trim };
    const shoe = p.shoeColor != null ? p.shoeColor : 0xf0f2f6;
    const cloth = [];
    const isAway = p.team.id === 'away';
    for (const [name, m] of Object.entries(mat)) {
      if (name.includes('(Outline)')) continue;
      if (name.includes('_Shoes_')) {
        this.paint(m, shoe, true);
        cloth.push(m);
      } else if (name.includes('_Bottoms_')) {
        this.paint(m, kit.shorts, true);
        cloth.push(m);
      } else if (name.includes('_Tops_') || name.includes('_CLOTH')) {
        // The away anime outfit is tinted with the bright team trim so the
        // two sides read clearly; the home side uses the primary jersey colour.
        this.paint(m, isAway ? kit.trim : kit.jersey, true);
        cloth.push(m);
      }
    }
    // Hair and skin stay textured; this keeps VRoid's anime face/eyes intact.
    this.clothMaterials = cloth;
  }

  setKit(kit, shoeColor) {
    if (kit) this.kit = kit;
    this.player.shoeColor = shoeColor ?? this.player.shoeColor;
    this.setAppearance();
  }

  update() {
    const p = this.player;
    if (!p.root) return;
    this.model.position.y = p.body.position.y;
    p.root.updateWorldMatrix(true, true);
    p.root.getWorldQuaternion(_qRoot);
    _qInv.copy(_qRoot).invert();

    const desired = {};
    for (const [targetName, group] of Object.entries(this.sourceMap)) {
      if (!group || !this.restQ[targetName]) continue;
      group.getWorldQuaternion(_qGroup).premultiply(_qInv);
      desired[targetName] = _qGroup.clone().multiply(this.restQ[targetName]);
    }

    for (const item of this.limbBones) {
      if (!item.group || !item.childGroup || !item.restDir) continue;
      item.group.getWorldPosition(_posA);
      item.childGroup.getWorldPosition(_posB);
      _posB.sub(_posA).applyQuaternion(_qInv).normalize();
      _qAlign.setFromUnitVectors(item.restDir, _posB);
      desired[item.target] = _qAlign.clone().multiply(this.restQ[item.target]);
    }

    for (const [targetName, qWant] of Object.entries(desired)) {
      const bone = this.bones[targetName];
      if (!bone) continue;
      const parentName = bone.parent?.name;
      if (parentName && desired[parentName]) {
        _qParent.copy(desired[parentName]);
      } else if (parentName && this.restQ[parentName]) {
        _qParent.copy(this.restQ[parentName]);
      } else {
        _qParent.identity();
      }
      _qParent.invert();
      bone.quaternion.copy(_qParent).multiply(qWant);
    }
    this.model.updateMatrixWorld(true);
  }

  dispose() {
    this.model.parent?.remove(this.model);
    for (const m of Object.values(this.materials)) m.dispose?.();
  }
}
