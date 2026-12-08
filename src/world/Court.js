// The playing surface and the two baskets.
import * as THREE from 'three';
import { COURT, TEAMS } from '../game/constants.js';
import { Hoop } from './Hoop.js';

export class Court {
  constructor(scene, factory) {
    this.scene = scene;
    this.factory = factory;
    this.group = new THREE.Group();
    this.group.name = 'court';
    scene.add(this.group);

    const { map, roughnessMap } = factory.createCourt();
    map.anisotropy = factory.maxAniso;
    this.surfaceMaterial = new THREE.MeshPhysicalMaterial({
      map,
      roughnessMap,
      roughness: 0.7,
      metalness: 0.04,
      clearcoat: 0.3,
      clearcoatRoughness: 0.3,
      envMapIntensity: 0.65,
    });
    const surface = new THREE.Mesh(new THREE.PlaneGeometry(33.85, 20.44), this.surfaceMaterial);
    surface.rotation.x = -Math.PI / 2;
    surface.position.y = 0.001;
    surface.receiveShadow = true;
    surface.name = 'floor';
    this.surface = surface;
    this.group.add(surface);

    // big dark arena floor beneath / around the court
    const concrete = new THREE.Mesh(
      new THREE.PlaneGeometry(90, 70),
      new THREE.MeshStandardMaterial({ color: 0x05080e, roughness: 0.85, metalness: 0.1 })
    );
    concrete.rotation.x = -Math.PI / 2;
    concrete.position.y = -0.04;
    concrete.receiveShadow = true;
    this.group.add(concrete);

    // subtle apron glass edge (gives a premium arena feel)
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x1d2a3d,
      roughness: 0.35,
      metalness: 0.6,
    });
    const edgeW = 33.85;
    const edgeH = 0.06;
    for (const z of [-10.22, 10.22]) {
      const edge = new THREE.Mesh(new THREE.BoxGeometry(edgeW, edgeH, 0.05), trimMat);
      edge.position.set(0, 0.005, z);
      this.group.add(edge);
    }

    this.hoops = {
      home: new Hoop(factory, 1, TEAMS.home.jersey),
      away: new Hoop(factory, -1, TEAMS.away.jersey),
    };
    this.group.add(this.hoops.home.group);
    this.group.add(this.hoops.away.group);

    // Referee crew (simple figures, they patrol the sidelines).
    this.refs = [];
    this.buildRefs();
  }

  buildRefs() {
    const stripe = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.8 });
    const white = new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.8 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xd7a074, roughness: 0.7 });
    const make = (x, z, flip) => {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.48, 6, 12), stripe);
      body.position.y = 1.05;
      body.castShadow = true;
      g.add(body);
      // vertical white stripes
      for (const sx of [-0.11, 0, 0.11]) {
        const s = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.62, 0.03), white);
        s.position.set(sx, 1.12, 0.19);
        g.add(s);
      }
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), skin);
      head.position.y = 1.53;
      head.castShadow = true;
      g.add(head);
      const hair = new THREE.Mesh(
        new THREE.SphereGeometry(0.132, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
        new THREE.MeshStandardMaterial({ color: 0x101010, roughness: 0.9 })
      );
      hair.position.y = 1.56;
      g.add(hair);
      for (const side of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.62, 4, 8), stripe);
        leg.position.set(side * 0.1, 0.42, 0);
        leg.castShadow = true;
        g.add(leg);
      }
      const shorts = new THREE.Mesh(
        new THREE.CylinderGeometry(0.21, 0.2, 0.28, 12),
        stripe
      );
      shorts.position.y = 0.78;
      g.add(shorts);
      g.position.set(x, 0, z);
      g.rotation.y = flip ? Math.PI : 0;
      this.group.add(g);
      return { group: g, x, z, phase: Math.random() * 10 };
    };
    this.refs.push(make(-2.0, -9.0, false));
    this.refs.push(make(9.0, 8.8, false));
    this.refs.push(make(-9.0, 8.8, false));
  }

  update(dt, game) {
    const sc = game?.shotClock ?? 24;
    this.hoops.home.update(dt, sc);
    this.hoops.away.update(dt, sc);
    if (game && game.ball) {
      const bx = game.ball.pos.x;
      // baseline refs slide gently with the ball, staying out of the way
      const r0 = this.refs[0];
      r0.group.position.x = THREE.MathUtils.clamp(bx, -8, 8);
      r0.group.position.z = -9.1;
      const r1 = this.refs[1];
      r1.group.position.z = 9.0;
      r1.group.position.x = THREE.MathUtils.clamp(bx + 7, -12, 12);
      const r2 = this.refs[2];
      r2.group.position.z = 9.0;
      r2.group.position.x = THREE.MathUtils.clamp(bx - 9, -12, 12);
      for (const r of this.refs) {
        r.phase += dt * 0.8;
        r.group.position.y = Math.abs(Math.sin(r.phase)) * 0.01;
      }
    }
  }

  net(sign) {
    const hoop = sign > 0 ? this.hoops.home : this.hoops.away;
    hoop.triggerNet(1);
  }
}
