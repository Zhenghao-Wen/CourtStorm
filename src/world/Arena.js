// The arena surrounding the court: bowl seating, crowd, LED ribbon, hanging
// jumbotron, banners, benches, courtside media and arena trussing.
import * as THREE from 'three';
import { TEAMS } from '../game/constants.js';
import { makeCanvas } from './Textures.js';
import { rand, makeRng } from '../utils/math.js';

const SEAT_COLORS = [
  '#c8102e', '#e8e8e8', '#7c0d1e', '#1b2738', '#d8a24a', '#9aa7b8',
  '#31d7e8', '#0c1e33', '#3b4a63', '#f0f4fa', '#8f1d2c', '#101820',
];

export class Arena {
  constructor(scene, factory) {
    this.scene = scene;
    this.factory = factory;
    this.group = new THREE.Group();
    this.group.name = 'arena';
    scene.add(this.group);
    this.rng = makeRng(0xa2e4a);
    this.excitement = 0;
    this.targetExcitement = 0;
    this.time = 0;
    this.crowd = [];
    this.ribbonTimer = 0;
    this.jumboTimer = 0;
    this.crowdTimer = 0;
    this.lightShow = 0;
    this.ribbon = factory.createRibbonBoard();
    this.jumbo = factory.createJumbotron();

    this.buildBowl();
    this.buildCrowd();
    this.buildCrowdFlashes();
    this.buildRibbon();
    this.buildJumbotron();
    this.buildBanners();
    this.buildCourtside();
    this.buildTrusses();
    this.buildWalls();
    this.buildShow();
  }

  // ---------------------------------------------------------------------------
  buildBowl() {
    const stepMat = new THREE.MeshStandardMaterial({
      color: 0x0a1019,
      roughness: 0.8,
      metalness: 0.2,
    });
    const seatMat = new THREE.MeshStandardMaterial({
      color: 0x111a28,
      roughness: 0.85,
      metalness: 0.05,
    });

    const sideRows = 8;
    for (const sign of [-1, 1]) {
      for (let row = 0; row < sideRows; row++) {
        const z = sign * (11.6 + row * 1.05);
        const h = 0.34 + row * 0.36;
        const step = new THREE.Mesh(new THREE.BoxGeometry(37, h, 1.08), stepMat);
        step.position.set(0, h / 2, z);
        step.receiveShadow = true;
        this.group.add(step);
        // seat strip
        const seats = new THREE.Mesh(new THREE.BoxGeometry(36.4, 0.09, 0.52), seatMat);
        seats.position.set(0, h + 0.045, z - sign * 0.12);
        this.group.add(seats);
      }
      // front rail
      const railMat = new THREE.MeshStandardMaterial({
        color: 0x4b5568,
        roughness: 0.4,
        metalness: 0.85,
      });
      for (let row = 0; row < sideRows; row += 3) {
        const top = 0.34 + row * 0.36 + 0.55;
        const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 36, 6), railMat);
        rail.rotation.z = Math.PI / 2;
        rail.position.set(0, top, sign * (11.05 + row * 1.05));
        this.group.add(rail);
      }
      // aisle steps
      for (const ax of [-12.2, 0.6, 12.2]) {
        const aisle = new THREE.Mesh(
          new THREE.BoxGeometry(1.5, 0.05, 8.6),
          new THREE.MeshStandardMaterial({ color: 0x1b2637, roughness: 0.9 })
        );
        aisle.rotation.x = -Math.atan(0.34 / 1.05);
        aisle.position.set(ax, 1.5, sign * 15.5);
        this.group.add(aisle);
      }
    }

    const endRows = 6;
    for (const sign of [-1, 1]) {
      for (let row = 0; row < endRows; row++) {
        const x = sign * (18.2 + row * 1.05);
        const h = 0.34 + row * 0.36;
        const step = new THREE.Mesh(new THREE.BoxGeometry(1.08, h, 31), stepMat);
        step.position.set(x, h / 2, 0);
        step.receiveShadow = true;
        this.group.add(step);
      }
      const railMat = new THREE.MeshStandardMaterial({
        color: 0x4b5568,
        roughness: 0.4,
        metalness: 0.85,
      });
      for (let row = 0; row < endRows; row += 3) {
        const top = 0.34 + row * 0.36 + 0.55;
        const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 30, 6), railMat);
        rail.rotation.x = Math.PI / 2;
        rail.position.set(sign * (17.7 + row * 1.05), top, 0);
        this.group.add(rail);
      }
    }

    // Lower bowl front wall / tunnel entrances
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x070c14,
      roughness: 0.9,
      metalness: 0.15,
    });
    for (const sign of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(38, 1.7, 0.35), wallMat);
      wall.position.set(0, 0.85, sign * 10.85);
      wall.receiveShadow = true;
      this.group.add(wall);
    }
    // tunnels
    for (const x of [-13.5, 13.5]) {
      const tunnel = new THREE.Mesh(
        new THREE.BoxGeometry(2.6, 2.5, 0.8),
        new THREE.MeshStandardMaterial({ color: 0x020305, roughness: 1 })
      );
      tunnel.position.set(x, 1.25, -11.15);
      this.group.add(tunnel);
      const glow = new THREE.Mesh(
        new THREE.PlaneGeometry(2.3, 1.7),
        new THREE.MeshBasicMaterial({ color: 0x113355, transparent: true, opacity: 0.5 })
      );
      glow.position.set(x, 1.25, -10.74);
      this.group.add(glow);
    }

    // baseline camera/media table
    const tableMat = new THREE.MeshStandardMaterial({ color: 0x0d1520, roughness: 0.6, metalness: 0.3 });
    const table = new THREE.Mesh(new THREE.BoxGeometry(7.5, 0.8, 0.65), tableMat);
    table.position.set(0, 0.4, 9.55);
    table.castShadow = true;
    this.group.add(table);
    const tableTop = new THREE.Mesh(
      new THREE.BoxGeometry(7.6, 0.06, 0.72),
      new THREE.MeshStandardMaterial({ color: 0x223046, roughness: 0.4, metalness: 0.5 })
    );
    tableTop.position.set(0, 0.82, 9.55);
    this.group.add(tableTop);
    for (let i = 0; i < 3; i++) {
      const monitor = new THREE.Mesh(
        new THREE.BoxGeometry(0.62, 0.4, 0.05),
        new THREE.MeshStandardMaterial({
          color: 0x05070a,
          emissive: 0x1c4f78,
          emissiveIntensity: 0.8,
          roughness: 0.3,
        })
      );
      monitor.position.set(-2.1 + i * 2.1, 1.08, 9.8);
      monitor.rotation.x = -0.18;
      this.group.add(monitor);
    }
  }

  // ---------------------------------------------------------------------------
  buildCrowd() {
    const rng = this.rng;
    const defs = [];
    const push = (x, y, z, face) => {
      if (rng() < 0.055) return; // empty seats
      defs.push({
        x: x + rand(rng, -0.08, 0.08),
        y,
        z,
        face,
        scale: rand(rng, 0.88, 1.06),
        phase: rng() * Math.PI * 2,
        color: new THREE.Color(SEAT_COLORS[Math.floor(rng() * SEAT_COLORS.length)]),
        skin: new THREE.Color().setHSL(rand(rng, 0.04, 0.09), rand(rng, 0.35, 0.6), rand(rng, 0.3, 0.68)),
      });
    };

    // side stands
    for (const sign of [-1, 1]) {
      for (let row = 0; row < 8; row++) {
        const z = sign * (11.6 + row * 1.05) - sign * 0.08;
        const y = 0.34 + row * 0.36 + 0.62;
        for (let x = -17.4; x <= 17.4; x += 0.63) {
          if (Math.abs(x % 12.2) < 0.75) continue; // aisles
          push(x, y, z, sign < 0 ? 0 : Math.PI);
        }
      }
    }
    // end stands
    for (const sign of [-1, 1]) {
      for (let row = 0; row < 6; row++) {
        const x = sign * (18.2 + row * 1.05);
        const y = 0.34 + row * 0.36 + 0.62;
        for (let z = -14.2; z <= 14.2; z += 0.64) {
          if (Math.abs(z % 8.4) < 0.8) continue;
          push(x, y, z, sign < 0 ? Math.PI / 2 : -Math.PI / 2);
        }
      }
    }

    const count = defs.length;
    const bodyGeo = new THREE.CapsuleGeometry(0.17, 0.34, 3, 7);
    const headGeo = new THREE.SphereGeometry(0.115, 8, 6);
    const bodyMat = new THREE.MeshStandardMaterial({
      roughness: 0.95,
      metalness: 0,
    });
    const headMat = new THREE.MeshStandardMaterial({
      roughness: 0.8,
      metalness: 0,
    });
    const bodies = new THREE.InstancedMesh(bodyGeo, bodyMat, count);
    const heads = new THREE.InstancedMesh(headGeo, headMat, count);
    bodies.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    heads.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const d = defs[i];
      dummy.position.set(d.x, d.y, d.z);
      dummy.rotation.set(0, d.face + rand(rng, -0.25, 0.25), 0);
      dummy.scale.setScalar(d.scale);
      dummy.updateMatrix();
      bodies.setMatrixAt(i, dummy.matrix);
      bodies.setColorAt(i, d.color);
      dummy.position.y = d.y + 0.45 * d.scale;
      dummy.updateMatrix();
      heads.setMatrixAt(i, dummy.matrix);
      heads.setColorAt(i, d.skin);
    }
    bodies.instanceColor.needsUpdate = true;
    heads.instanceColor.needsUpdate = true;
    bodies.frustumCulled = false;
    heads.frustumCulled = false;
    this.group.add(bodies, heads);
    this.crowdBodies = bodies;
    this.crowdHeads = heads;
    this.crowdDefs = defs;
    this.crowdDummy = dummy;
    this.crowdBodies = bodies;
  }

  buildCrowdFlashes() {
    const count = 54;
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const tex = this.factory.createFlashSprite();
    const mat = new THREE.PointsMaterial({
      map: tex,
      size: 0.62,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      sizeAttenuation: true,
    });
    this.flashPoints = new THREE.Points(geo, mat);
    this.flashPoints.visible = false;
    this.flashPoints.frustumCulled = false;
    this.group.add(this.flashPoints);
    this.flashPositions = positions;
    this.flashTime = 0;
  }

  triggerCrowdFlash() {
    if (!this.flashPoints || !this.crowdDefs?.length) return;
    const pos = this.flashPositions;
    for (let i = 0; i < 54; i++) {
      const d = this.crowdDefs[Math.floor(this.rng() * this.crowdDefs.length)];
      pos[i * 3] = d.x + (this.rng() - 0.5) * 0.4;
      pos[i * 3 + 1] = d.y + 0.55;
      pos[i * 3 + 2] = d.z + (this.rng() - 0.5) * 0.4;
    }
    this.flashPoints.geometry.attributes.position.needsUpdate = true;
    this.flashTime = 1.0;
    this.flashPoints.visible = true;
  }

  // ---------------------------------------------------------------------------
  buildRibbon() {
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x05080d,
      roughness: 0.5,
      metalness: 0.6,
    });
    const boardMat = new THREE.MeshBasicMaterial({
      map: this.ribbon.texture,
      toneMapped: false,
    });
    // side ribbons
    for (const sign of [-1, 1]) {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(33, 1.35, 0.18), frameMat);
      frame.position.set(0, 1.05, sign * 10.45);
      this.group.add(frame);
      const board = new THREE.Mesh(new THREE.PlaneGeometry(32.4, 1.1), boardMat);
      board.position.set(0, 1.08, sign * 10.34);
      board.rotation.y = sign > 0 ? Math.PI : 0;
      this.group.add(board);
    }
    // end ribbons
    for (const sign of [-1, 1]) {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.35, 20.2), frameMat);
      frame.position.set(sign * 17.55, 1.05, 0);
      this.group.add(frame);
      const board = new THREE.Mesh(new THREE.PlaneGeometry(19.8, 1.1), boardMat);
      board.position.set(sign * 17.44, 1.08, 0);
      board.rotation.y = sign > 0 ? -Math.PI / 2 : Math.PI / 2;
      this.group.add(board);
    }
  }

  // ---------------------------------------------------------------------------
  buildJumbotron() {
    const g = new THREE.Group();
    const size = 7.0;
    const h = 3.5;
    const screenMat = new THREE.MeshBasicMaterial({
      map: this.jumbo.texture,
      toneMapped: false,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x05070b,
      roughness: 0.5,
      metalness: 0.6,
    });
    const cube = new THREE.Mesh(
      new THREE.BoxGeometry(size, h, size),
      [screenMat, screenMat, darkMat, darkMat, screenMat, screenMat]
    );
    g.add(cube);

    // frame
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x0e1624,
      roughness: 0.4,
      metalness: 0.7,
    });
    for (const y of [-h / 2 - 0.1, h / 2 + 0.1]) {
      const ring = new THREE.Mesh(new THREE.BoxGeometry(size + 0.3, 0.22, size + 0.3), frameMat);
      ring.position.y = y;
      g.add(ring);
    }
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, h + 0.5, 0.22), frameMat);
        post.position.set((sx * size) / 2, 0, (sz * size) / 2);
        g.add(post);
      }
    }

    g.position.set(0, 20.2, 0);
    this.group.add(g);
    this.jumboGroup = g;

    // support cables
    const cableMat = new THREE.LineBasicMaterial({ color: 0x3a4456, transparent: true, opacity: 0.7 });
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const geo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3((sx * size) / 2, 20.2 + h / 2, (sz * size) / 2),
          new THREE.Vector3((sx * size) / 2, 27.5, (sz * size) / 2),
        ]);
        this.group.add(new THREE.Line(geo, cableMat));
      }
    }
  }

  // ---------------------------------------------------------------------------
  buildBanners() {
    const years = ['2025', '2023', '2019', '2014', '2011', '2008'];
    const z = -19.6;
    years.forEach((year, i) => {
      const tex = this.factory.createBanner(
        i === 0 ? 'CHAMPIONS' : i === 3 ? 'CONFERENCE' : 'DIVISION',
        year,
        i === 0 ? '#f6c453' : '#9fb4d8'
      );
      const mat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.85,
        metalness: 0.05,
        side: THREE.DoubleSide,
        emissive: 0x0a1020,
        emissiveIntensity: 0.4,
      });
      const banner = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 3.3), mat);
      banner.position.set(-9.5 + i * 3.8, 12.2, z);
      this.group.add(banner);
    });
  }

  // ---------------------------------------------------------------------------
  simplePerson(color, skin, { seated = false } = {}) {
    const g = new THREE.Group();
    const jersey = new THREE.MeshStandardMaterial({ color, roughness: 0.8 });
    const skinMat = new THREE.MeshStandardMaterial({ color: skin, roughness: 0.7 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x0b0f16, roughness: 0.9 });
    if (seated) {
      const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.35, 4, 8), jersey);
      torso.position.y = 0.82;
      torso.rotation.x = -0.1;
      g.add(torso);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.125, 12, 10), skinMat);
      head.position.y = 1.26;
      g.add(head);
      for (const side of [-1, 1]) {
        const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.34, 4, 8), dark);
        thigh.rotation.x = Math.PI / 2;
        thigh.position.set(side * 0.1, 0.55, 0.18);
        g.add(thigh);
        const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.38, 4, 8), dark);
        shin.position.set(side * 0.1, 0.25, 0.4);
        g.add(shin);
      }
    } else {
      const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.48, 4, 8), jersey);
      torso.position.y = 1.1;
      g.add(torso);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), skinMat);
      head.position.y = 1.58;
      g.add(head);
      for (const side of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.7, 4, 8), dark);
        leg.position.set(side * 0.1, 0.45, 0);
        g.add(leg);
        const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.42, 4, 8), skinMat);
        arm.position.set(side * 0.29, 1.13, 0);
        g.add(arm);
      }
    }
    g.traverse((o) => {
      if (o.isMesh) o.castShadow = true;
    });
    return g;
  }

  buildCourtside() {
    const rng = this.rng;
    // bench along the far sideline
    const benchMat = new THREE.MeshStandardMaterial({ color: 0x0d1422, roughness: 0.7, metalness: 0.2 });
    for (let i = 0; i < 9; i++) {
      const x = -5.6 + i * 1.5;
      const chair = new THREE.Group();
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.09, 0.5), benchMat);
      seat.position.y = 0.46;
      chair.add(seat);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.5, 0.07), benchMat);
      back.position.set(0, 0.72, -0.22);
      chair.add(back);
      for (const sx of [-0.2, 0.2]) {
        for (const sz of [-0.18, 0.18]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.46, 6), benchMat);
          leg.position.set(sx, 0.23, sz);
          chair.add(leg);
        }
      }
      chair.position.set(x, 0, -9.7);
      this.group.add(chair);

      if (i < 6) {
        const player = this.simplePerson(i % 2 ? TEAMS.home.jersey : 0x1b2638, 0x9a6a45, { seated: true });
        player.position.set(x, 0, -9.68);
        player.rotation.y = 0;
        this.group.add(player);
      }
    }
    // coach standing
    const coach = this.simplePerson(0x101a2a, 0xc98f61, { seated: false });
    coach.position.set(5.8, 0, -9.0);
    coach.rotation.y = Math.PI;
    this.group.add(coach);

    // coolers, towels, water bottles
    const coolerMat = new THREE.MeshStandardMaterial({ color: 0xd8232e, roughness: 0.5 });
    for (const x of [-8.6, 8.2]) {
      const cooler = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.45, 0.45), coolerMat);
      cooler.position.set(x, 0.22, -9.3);
      cooler.castShadow = true;
      this.group.add(cooler);
      const lid = new THREE.Mesh(
        new THREE.BoxGeometry(0.72, 0.06, 0.47),
        new THREE.MeshStandardMaterial({ color: 0xf0f0f0, roughness: 0.4 })
      );
      lid.position.set(x, 0.47, -9.3);
      this.group.add(lid);
    }
    // staff at scorer table
    for (const x of [-2.4, 0, 2.4]) {
      const staff = this.simplePerson(0x18202e, 0xb07c50, { seated: true });
      staff.position.set(x, 0, 10.35);
      staff.rotation.y = Math.PI;
      this.group.add(staff);
    }

    // courtside cameras on the baselines
    const camMat = new THREE.MeshStandardMaterial({ color: 0x10141c, roughness: 0.5, metalness: 0.4 });
    for (const [x, z, rot] of [[11.4, 8.6, Math.PI], [-11.4, 8.6, Math.PI], [-13.8, -8.6, 0], [13.8, -8.6, 0]]) {
      const rig = new THREE.Group();
      const tripod = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.06, 1.2, 6), camMat);
      tripod.position.y = 0.6;
      rig.add(tripod);
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.25, 0.5), camMat);
      body.position.y = 1.3;
      rig.add(body);
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.24, 12), camMat);
      lens.rotation.x = Math.PI / 2;
      lens.position.set(0, 1.3, 0.32);
      rig.add(lens);
      rig.position.set(x, 0, z);
      rig.rotation.y = rot;
      this.group.add(rig);
    }

    // court-side LED advertising boards
    const ads = [
      ['COURTSTORM', '风暴主场', '#f6c453'],
      ['NIU AIR', '天生飞人', '#31d7e8'],
      ['STORM ENERGY', '风暴能量饮料', '#ff5a3c'],
    ];
    let idx = 0;
    for (const x of [-9.6, 0.2, 9.8]) {
      for (const sign of [-1, 1]) {
        const ad = ads[idx % ads.length];
        idx++;
        const tex = this.factory.createAdBoard(ad[0], ad[1], ad[2]);
        const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
        const board = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.62), mat);
        board.position.set(x, 0.36, sign * 9.98);
        board.rotation.y = sign > 0 ? Math.PI : 0;
        this.group.add(board);
        const back = new THREE.Mesh(
          new THREE.BoxGeometry(3.3, 0.7, 0.08),
          new THREE.MeshStandardMaterial({ color: 0x05080e, roughness: 0.6 })
        );
        back.position.set(x, 0.36, sign * 10.03);
        this.group.add(back);
      }
    }
  }

  // ---------------------------------------------------------------------------
  buildTrusses() {
    const steel = new THREE.MeshStandardMaterial({
      color: 0x1a2331,
      roughness: 0.35,
      metalness: 0.9,
    });
    const glow = new THREE.MeshBasicMaterial({ color: 0xeaf4ff, toneMapped: false });
    const y = 25.5;
    for (const z of [-14, 0, 14]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(44, 0.25, 0.25), steel);
      beam.position.set(0, y, z);
      this.group.add(beam);
    }
    for (const x of [-20, -10, 0, 10, 20]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.25, 28), steel);
      beam.position.set(x, y + 0.2, 0);
      this.group.add(beam);
    }
    // lighting banks
    for (const [x, z] of [[-11, -8], [11, -8], [-11, 8], [11, 8]]) {
      const bank = new THREE.Group();
      const shell = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.35, 1.1), steel);
      bank.add(shell);
      for (let i = 0; i < 6; i++) {
        const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.14, 12), glow);
        lamp.rotation.x = Math.PI / 2;
        lamp.position.set(-1.0 + (i % 3) * 0.95, -0.24, i < 3 ? -0.28 : 0.28);
        bank.add(lamp);
      }
      bank.position.set(x, 24.3, z);
      this.group.add(bank);
      // volumetric-looking beam
      const cone = new THREE.Mesh(
        new THREE.CylinderGeometry(0.7, 5.2, 20.5, 24, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0x8fb6ff,
          transparent: true,
          opacity: 0.022,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      cone.position.set(x, 14, z);
      this.beams = this.beams || [];
      this.beams.push(cone.material);
      this.group.add(cone);
    }
    // speaker / scoreboard rig
    const rig = new THREE.Mesh(new THREE.BoxGeometry(10, 0.4, 10), steel);
    rig.position.set(0, 24.8, 0);
    this.group.add(rig);
  }

  // ---------------------------------------------------------------------------
  buildWalls() {
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x04070d,
      roughness: 0.95,
      metalness: 0.1,
    });
    for (const sign of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(44, 26), wallMat);
      wall.position.set(0, 13, sign * 20.5);
      wall.rotation.y = sign > 0 ? Math.PI : 0;
      this.group.add(wall);
      // vertical light strips
      for (const x of [-17, -8, 0, 8, 17]) {
        const strip = new THREE.Mesh(
          new THREE.PlaneGeometry(0.22, 18),
          new THREE.MeshBasicMaterial({
            color: sign > 0 ? 0x2a4c7a : 0x876018,
            transparent: true,
            opacity: 0.55,
            toneMapped: false,
          })
        );
        strip.position.set(x, 10, sign * 20.4);
        strip.rotation.y = sign > 0 ? Math.PI : 0;
        this.group.add(strip);
      }
    }
    for (const sign of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(40, 26), wallMat);
      wall.position.set(sign * 22.5, 13, 0);
      wall.rotation.y = sign > 0 ? -Math.PI / 2 : Math.PI / 2;
      this.group.add(wall);

      // A big illuminated end-wall fascia. This is the part of the building
      // the third-person camera sees beyond the attacking basket, so it gets
      // a proper arena billboard instead of a black wall.
      const ad = this.factory.createAdBoard(
        sign > 0 ? 'SHANGHAI STORM' : 'LOS ANGELES BLAZE',
        sign > 0 ? '风暴主场 · COURTSIDE' : '烈焰客场 · NIGHT GAME',
        sign > 0 ? '#f6c453' : '#31d7e8'
      );
      const board = new THREE.Mesh(
        new THREE.PlaneGeometry(15, 3.75),
        new THREE.MeshBasicMaterial({ map: ad, toneMapped: false })
      );
      board.position.set(sign * 22.26, 6.35, 0);
      board.rotation.y = sign > 0 ? -Math.PI / 2 : Math.PI / 2;
      this.group.add(board);

      const frame = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 4.15, 15.5),
        new THREE.MeshStandardMaterial({ color: 0x080d16, roughness: 0.4, metalness: 0.6 })
      );
      frame.position.set(sign * 22.42, 6.35, 0);
      this.group.add(frame);

      for (const y of [9.1, 11.4]) {
        const strip = new THREE.Mesh(
          new THREE.BoxGeometry(0.1, 0.16, 28),
          new THREE.MeshBasicMaterial({
            color: sign > 0 ? 0xf6c453 : 0x31d7e8,
            toneMapped: false,
          })
        );
        strip.position.set(sign * 22.33, y, 0);
        this.group.add(strip);
      }
      for (const z of [-13.5, 13.5]) {
        const strip = new THREE.Mesh(
          new THREE.BoxGeometry(0.1, 6.5, 0.16),
          new THREE.MeshBasicMaterial({
            color: sign > 0 ? 0xc8102e : 0x0c4b5a,
            toneMapped: false,
          })
        );
        strip.position.set(sign * 22.33, 11.0, z);
        this.group.add(strip);
      }
    }
    // ceiling
    const ceiling = new THREE.Mesh(
      new THREE.PlaneGeometry(46, 42),
      new THREE.MeshStandardMaterial({ color: 0x020408, roughness: 1 })
    );
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = 27;
    this.group.add(ceiling);
  }

  updateCrowd() {
    const dummy = this.crowdDummy;
    const ex = this.excitement;
    const bodies = this.crowdBodies;
    const heads = this.crowdHeads;
    const defs = this.crowdDefs;
    for (let i = 0; i < defs.length; i++) {
      const d = defs[i];
      const wave = this.halftimeTimer > 0 ? Math.sin(this.time * 3.1 - d.x * 0.5) * 0.075 : 0;
      const bob = Math.sin(this.time * (1.3 + (i % 5) * 0.08) + d.phase) * (0.008 + ex * 0.06) + wave;
      const sway = Math.sin(this.time * 0.7 + d.phase) * (0.01 + ex * 0.03);
      dummy.position.set(d.x + sway, d.y + bob, d.z);
      dummy.rotation.set(0, d.face, 0);
      dummy.scale.setScalar(d.scale);
      dummy.updateMatrix();
      bodies.setMatrixAt(i, dummy.matrix);
      dummy.position.y = d.y + bob + 0.45 * d.scale;
      dummy.updateMatrix();
      heads.setMatrixAt(i, dummy.matrix);
    }
    bodies.instanceMatrix.needsUpdate = true;
    heads.instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------------------------------
  // Halftime show: a small procedural dance crew, confetti and wave.
  buildShow() {
    this.halftimeTimer = 0;
    this.dancers = [];
    this.dancersGroup = new THREE.Group();
    this.dancersGroup.visible = false;
    this.group.add(this.dancersGroup);

    const skin = new THREE.MeshStandardMaterial({ color: 0xb97a52, roughness: 0.82 });
    const hair = new THREE.MeshStandardMaterial({ color: 0x14100e, roughness: 0.9 });
    const palette = [0xe5243b, 0xf6c453, 0x31d7e8, 0xf4f7ff];
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      g.position.set(-0.6 + i * 1.8, 0, 1.7);
      const trim = new THREE.MeshStandardMaterial({
        color: palette[i],
        roughness: 0.55,
        metalness: 0.12,
        emissive: palette[i],
        emissiveIntensity: 0.12,
      });
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.36, 4, 10), trim);
      body.position.y = 1.12;
      body.castShadow = true;
      g.add(body);
      const skirt = new THREE.Mesh(new THREE.ConeGeometry(0.29, 0.34, 14), trim);
      skirt.position.y = 0.82;
      skirt.castShadow = true;
      g.add(skirt);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.135, 12, 10), skin);
      head.position.y = 1.6;
      head.castShadow = true;
      g.add(head);
      const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.142, 12, 8, 0, Math.PI * 2, 0, 1.35), hair);
      hairCap.position.y = 1.63;
      g.add(hairCap);
      const armL = new THREE.Group();
      const armR = new THREE.Group();
      for (const [arm, side] of [[armL, -1], [armR, 1]]) {
        arm.position.set(side * 0.18, 1.38, 0);
        const limb = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.045, 0.3, 8), skin);
        limb.position.y = -0.15;
        limb.castShadow = true;
        arm.add(limb);
        const pom = new THREE.Mesh(
          new THREE.SphereGeometry(0.085, 10, 8),
          new THREE.MeshStandardMaterial({
            color: palette[(i + 1) % palette.length],
            roughness: 0.55,
            emissive: palette[(i + 1) % palette.length],
            emissiveIntensity: 0.25,
          })
        );
        pom.position.y = -0.34;
        arm.add(pom);
        g.add(arm);
      }
      const legL = new THREE.Group();
      const legR = new THREE.Group();
      for (const [leg, side] of [[legL, -1], [legR, 1]]) {
        leg.position.set(side * 0.085, 0.72, 0);
        const limb = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.42, 8), skin);
        limb.position.y = -0.21;
        limb.castShadow = true;
        leg.add(limb);
        g.add(leg);
      }
      g.userData = { armL, armR, legL, legR, phase: i * 1.7 };
      this.dancers.push(g);
      this.dancersGroup.add(g);
    }

    // Confetti is a point cloud with per-particle colors; cheap and legible
    // even at mobile resolutions.
    const count = 180;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    this.confettiParts = [];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.2,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      toneMapped: false,
    });
    this.confettiPoints = new THREE.Points(geo, mat);
    this.confettiPoints.visible = false;
    this.confettiPoints.frustumCulled = false;
    this.group.add(this.confettiPoints);
    this.confettiPositions = positions;
    this.confettiColors = colors;
    this.confettiTimer = 0;
    const confettiPalette = [0xe5243b, 0xf6c453, 0x31d7e8, 0xf4f7ff, 0xff7b2e];
    for (let i = 0; i < count; i++) {
      const c = new THREE.Color(confettiPalette[i % confettiPalette.length]);
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
      this.confettiParts.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 });
    }
    this.confettiPoints.geometry.attributes.color.needsUpdate = true;
  }

  startConfetti(duration = 9) {
    if (!this.confettiPoints) return;
    this.confettiTimer = duration;
    this.confettiPoints.visible = true;
    for (let i = 0; i < this.confettiParts.length; i++) {
      const part = this.confettiParts[i];
      part.x = rand(this.rng, -18, 18);
      part.y = rand(this.rng, 4.5, 10);
      part.z = rand(this.rng, -13, 13);
      part.vx = rand(this.rng, -0.35, 0.35);
      part.vy = rand(this.rng, -2.6, -1.2);
      part.vz = rand(this.rng, -0.35, 0.35);
      this.confettiPositions[i * 3] = part.x;
      this.confettiPositions[i * 3 + 1] = part.y;
      this.confettiPositions[i * 3 + 2] = part.z;
    }
    this.confettiPoints.geometry.attributes.position.needsUpdate = true;
  }

  updateConfetti(dt) {
    if (!this.confettiPoints || !this.confettiPoints.visible) return;
    this.confettiTimer = Math.max(0, this.confettiTimer - dt);
    for (let i = 0; i < this.confettiParts.length; i++) {
      const part = this.confettiParts[i];
      part.vy -= 2.8 * dt;
      part.x += part.vx * dt + Math.sin(this.time * 2 + i) * 0.02;
      part.y += part.vy * dt;
      part.z += part.vz * dt;
      if (part.y < 0.1) part.y = 0.1;
      this.confettiPositions[i * 3] = part.x;
      this.confettiPositions[i * 3 + 1] = part.y;
      this.confettiPositions[i * 3 + 2] = part.z;
    }
    this.confettiPoints.geometry.attributes.position.needsUpdate = true;
    if (this.confettiTimer <= 0) this.confettiPoints.visible = false;
  }

  startHalftimeShow(duration = 14) {
    this.halftimeTimer = duration;
    this.dancersGroup.visible = true;
    this.startConfetti(duration);
    this.setExcitement(1.25);
    this.triggerLightShow();
  }

  stopHalftimeShow() {
    this.halftimeTimer = 0;
    if (this.dancersGroup) this.dancersGroup.visible = false;
    if (this.confettiPoints) this.confettiPoints.visible = false;
    this.confettiTimer = 0;
  }

  updateDancers(dt) {
    for (const g of this.dancers) {
      const { armL, armR, legL, legR, phase } = g.userData;
      const t = this.time * 4.2 + phase;
      g.position.y = Math.abs(Math.sin(t)) * 0.1;
      g.rotation.y = Math.sin(t * 0.5) * 0.3;
      armL.rotation.z = -0.7 - Math.sin(t) * 0.9;
      armR.rotation.z = 0.7 + Math.sin(t + 0.6) * 0.9;
      legL.rotation.x = Math.sin(t) * 0.3;
      legR.rotation.x = -Math.sin(t) * 0.3;
      g.rotation.z = Math.sin(t * 0.5) * 0.03;
    }
  }

  // ---------------------------------------------------------------------------
  setExcitement(value) {
    this.targetExcitement = Math.max(0, Math.min(1.4, value));
  }

  triggerLightShow() {
    this.lightShow = 2.5;
    this.triggerCrowdFlash();
  }

  update(dt, state, message) {
    this.time += dt;
    this.excitement += (this.targetExcitement - this.excitement) * (1 - Math.exp(-2 * dt));
    this.excitement *= Math.exp(-0.5 * dt);

    // crowd idle animation (bodies + heads bob and lean); 20 Hz is plenty
    this.crowdTimer += dt;
    if (this.crowdTimer >= 0.05) {
      this.crowdTimer = 0;
      this.updateCrowd();
    }

    if (this.halftimeTimer > 0) {
      this.halftimeTimer = Math.max(0, this.halftimeTimer - dt);
      this.updateDancers(dt);
      if (this.halftimeTimer <= 0) this.dancersGroup.visible = false;
    }
    this.updateConfetti(dt);

    // camera flashes in the crowd
    if (this.flashTime > 0) {
      this.flashTime = Math.max(0, this.flashTime - dt);
      const p = 1 - this.flashTime;
      this.flashPoints.material.opacity = Math.sin(Math.min(1, p) * Math.PI) * 0.95;
      if (this.flashTime <= 0) this.flashPoints.visible = false;
    }
    // arena light show
    if (this.lightShow > 0) {
      this.lightShow = Math.max(0, this.lightShow - dt);
      const pulse = 0.022 + (0.5 + 0.5 * Math.sin(this.time * 12)) * 0.11 * (this.lightShow / 2.5);
      if (this.beams) for (const m of this.beams) m.opacity = pulse;
    }

    // jumbotron floats a little and updates slowly
    this.jumboGroup.position.y = 20.2 + Math.sin(this.time * 0.5) * 0.04;
    this.jumboGroup.rotation.y = Math.sin(this.time * 0.08) * 0.015;
    this.ribbonTimer += dt;
    if (this.ribbonTimer > 0.4) {
      this.ribbonTimer = 0;
      this.ribbon.draw(
        {
          ...state,
          message: message || 'COURTSTORM ARENA',
        },
        0.4
      );
    }
    this.jumboTimer += dt;
    if (this.jumboTimer > 0.5) {
      this.jumboTimer = 0;
      if (this.jumboGroup.visible) this.jumbo.draw(state, 0.5);
    }
  }
}
