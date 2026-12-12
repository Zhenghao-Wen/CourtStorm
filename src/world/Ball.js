// The ball: dribble anchoring, passes, shot trajectories, rim/backboard/floor
// collisions, rebounding and out-of-bounds detection.
import * as THREE from 'three';
import { BALL_RADIUS, COURT, GRAVITY } from '../game/constants.js';
import { clamp } from '../utils/math.js';

export class Ball {
  constructor(scene, factory) {
    this.scene = scene;
    this.radius = BALL_RADIUS;
    this.pos = new THREE.Vector3(0, 1.2, 0);
    this.prevPos = this.pos.clone();
    this.vel = new THREE.Vector3();
    this.spin = new THREE.Vector3();
    this.state = 'dead';
    this.owner = null;
    this.lastTouch = null;
    this.lastTouchTeam = null;
    this.shot = null;
    this.pass = null;
    this.outFlag = false;
    this.time = 0;
    this.game = null;
    this.dribblePhase = 0;
    this.visible = true;

    const { map, bumpMap } = factory.createBall();
    this.material = new THREE.MeshStandardMaterial({
      map,
      bumpMap,
      bumpScale: 0.006,
      roughness: 0.62,
      metalness: 0.02,
      envMapIntensity: 0.55,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(BALL_RADIUS, 40, 28), this.material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = false;
    scene.add(this.mesh);

    // soft contact shadow blob
    const shadowTex = factory.createShadowBlob();
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.72, 0.72),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
      })
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.012;
    this.shadow.renderOrder = 1;
    scene.add(this.shadow);

    // A subtle motion trail makes shots and passes readable from the high
    // camera without looking like a cartoon effect.
    const trailGeo = new THREE.BufferGeometry();
    this.trailPositions = new Float32Array(22 * 3);
    trailGeo.setAttribute('position', new THREE.BufferAttribute(this.trailPositions, 3));
    trailGeo.setDrawRange(0, 22);
    this.trailLine = new THREE.Line(
      trailGeo,
      new THREE.LineBasicMaterial({
        color: 0xffcf8a,
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
        toneMapped: false,
      })
    );
    this.trailLine.frustumCulled = false;
    this.trailLine.visible = false;
    this.trailHistory = Array.from({ length: 22 }, () => new THREE.Vector3(0, -5, 0));
    scene.add(this.trailLine);
  }

  reset(pos = new THREE.Vector3(0, 1.2, 0)) {
    this.pos.copy(pos);
    this.prevPos.copy(pos);
    this.vel.set(0, 0, 0);
    this.spin.set(0, 0, 0);
    this.state = 'dead';
    this.owner = null;
    this.shot = null;
    this.pass = null;
    this.outFlag = false;
    this.visible = true;
    this.mesh.visible = true;
    this.shadow.visible = true;
    if (this.trailLine) this.trailLine.visible = false;
    if (this.trailHistory) for (const p of this.trailHistory) p.set(0, -5, 0);
  }

  giveTo(player) {
    this.owner = player;
    this.state = player ? 'dribble' : 'dead';
    this.visible = true;
    this.mesh.visible = !!player;
    this.shadow.visible = !!player;
    this.shot = null;
    this.pass = null;
    this.vel.set(0, 0, 0);
    this.lastTouch = player;
    this.lastTouchTeam = player?.team ?? null;
    this.outFlag = false;
    if (player) {
      player.hasBall = true;
      player.onGainBall();
    }
  }

  release() {
    if (this.owner) {
      this.owner.hasBall = false;
    }
    this.owner = null;
  }

  setLoose(pos, vel, lastTouch = null) {
    this.release();
    this.state = 'loose';
    this.pos.copy(pos);
    this.prevPos.copy(pos);
    this.vel.copy(vel);
    this.shot = null;
    this.pass = null;
    this.outFlag = false;
    if (lastTouch) {
      this.lastTouch = lastTouch;
      this.lastTouchTeam = lastTouch.team;
    }
    this.visible = true;
  }

  // -------------------------------------------------------------------------
  // Shots
  // -------------------------------------------------------------------------
  awardScore(game) {
    const shot = this.shot;
    if (!shot || shot.scored) return;
    shot.scored = true;
    shot.resolved = true;
    shot.scorePending = false;
    shot.scoredAtY = shot.scoredAtY ?? this.pos.y;
    this.vel.x *= 0.12;
    this.vel.z *= 0.12;
    this.vel.y = Math.min(this.vel.y, -1.4);
    game?.onShotScored?.(this, shot);
  }

  launchShot({
    target,
    flightTime,
    shooter,
    points,
    hoopSign,
    shotType = 'jumper',
    apexHeight = null,
    speedScale = 1,
  }) {
    this.release();
    const start = this.pos.clone();
    const dist = Math.hypot(target.x - start.x, target.z - start.z);
    let t;
    let vx;
    let vz;
    let vy;
    if (apexHeight && apexHeight > Math.max(start.y, target.y) + 0.08) {
      // Solve a true ballistic arc with a deliberate apex. This produces a
      // much more natural rainbow shot than a fixed flight time.
      const apex = Math.max(apexHeight, start.y + 0.3, target.y + 0.25);
      vy = Math.sqrt(2 * GRAVITY * (apex - start.y));
      const tUp = vy / GRAVITY;
      const tDown = Math.sqrt(Math.max(0.02, (2 * (apex - target.y)) / GRAVITY));
      t = clamp(tUp + tDown, 0.3, 1.9);
      vx = (target.x - start.x) / t;
      vz = (target.z - start.z) / t;
    } else {
      t = clamp(flightTime ?? dist * 0.06 + 0.56, 0.42, 1.35);
      vx = (target.x - start.x) / t;
      vz = (target.z - start.z) / t;
      vy = (target.y - start.y + 0.5 * GRAVITY * t * t) / t;
    }
    this.vel.set(vx * speedScale, vy * speedScale, vz * speedScale);
    this.state = 'shot';
    this.shot = {
      shooter,
      points,
      hoopSign,
      shotType,
      t,
      elapsed: 0,
      scored: false,
      rimHit: false,
      boardHit: false,
      resolved: false,
      target: target.clone ? target.clone() : { ...target },
      start: start.clone(),
      lastBounce: 0,
    };
    this.lastTouch = shooter;
    this.lastTouchTeam = shooter?.team;
    this.outFlag = false;
    this.spin.set(-this.vel.z * 6, 0, this.vel.x * 6);
    if (shooter) shooter.onShotReleased(this);
  }

  // -------------------------------------------------------------------------
  // Passes
  // -------------------------------------------------------------------------
  launchPass({ receiver, from, target, flightTime, lead = 0, bounce = false }) {
    this.release();
    const start = from || this.pos.clone();
    this.pos.copy(start);
    const t = clamp(flightTime ?? Math.hypot(target.x - start.x, target.z - start.z) / 13 + 0.14, 0.22, 0.85);
    const tx = target.x + (receiver?.vel.x ?? 0) * lead;
    const tz = target.z + (receiver?.vel.z ?? 0) * lead;
    const ty = target.y;
    const vx = (tx - start.x) / t;
    const vz = (tz - start.z) / t;
    const vy = (ty - start.y + 0.5 * GRAVITY * t * t) / t;
    this.vel.set(vx, vy, vz);
    this.state = 'pass';
    this.pass = {
      receiver,
      target: new THREE.Vector3(tx, ty, tz),
      elapsed: 0,
      t,
      bounce,
      fromTeam: receiver?.team,
      intercepted: false,
      canIntercept: true,
    };
    this.lastTouch = this.pass.receiver;
    this.lastTouchTeam = receiver?.team;
    this.outFlag = false;
  }

  setTip(pos, vel) {
    this.release();
    this.state = 'tip';
    this.pos.copy(pos);
    this.prevPos.copy(pos);
    this.vel.copy(vel);
    this.shot = null;
    this.pass = null;
    this.outFlag = false;
  }

  // -------------------------------------------------------------------------
  update(dt, game) {
    this.game = game;
    this.time += dt;
    if (this.state === 'dead') {
      this.mesh.visible = false;
      this.shadow.visible = false;
      return;
    }
    this.prevPos.copy(this.pos);
    const prevY = this.prevPos.y;

    if ((this.state === 'held' || this.state === 'dribble') && this.owner) {
      if (this.state === 'held') this.owner.getHeldBallPosition(this.pos);
      else this.owner.getDribbleBallPosition(this.pos);
      this.vel.set(0, 0, 0);
      this.spin.multiplyScalar(Math.exp(-3 * dt));
      this.outFlag = false;
    } else {
      // integrate
      if (this.state !== 'tip' || true) {
        this.vel.y -= GRAVITY * dt;
      }
      this.pos.addScaledVector(this.vel, dt);

      this.handleCollisions(dt, prevY, prevY, game);
    }

    // sync mesh / spin
    this.mesh.position.copy(this.pos);
    const speed = this.vel.length();
    if (speed > 0.05) {
      this.mesh.rotation.x += this.spin.x * dt;
      this.mesh.rotation.y += this.spin.y * dt;
      this.mesh.rotation.z += this.spin.z * dt;
    }

    // shot/pass trail
    if (this.state === 'shot' || this.state === 'pass') {
      const hist = this.trailHistory;
      const last = hist.pop();
      last.copy(this.pos);
      hist.unshift(last);
      for (let i = 0; i < hist.length; i++) {
        const p = hist[i];
        this.trailPositions[i * 3] = p.x;
        this.trailPositions[i * 3 + 1] = p.y;
        this.trailPositions[i * 3 + 2] = p.z;
      }
      this.trailLine.geometry.attributes.position.needsUpdate = true;
      this.trailLine.visible = true;
      this.trailLine.material.opacity = this.state === 'pass' ? 0.28 : 0.42;
    } else {
      this.trailLine.visible = false;
    }

    // shadow
    this.shadow.position.set(this.pos.x, 0.012, this.pos.z);
    const h = Math.max(0, this.pos.y);
    const s = clamp(0.7 + h * 0.12, 0.7, 1.8);
    this.shadow.scale.setScalar(s);
    this.shadow.material.opacity = clamp(0.5 - h * 0.035, 0.08, 0.5);

    // state-specific logic
    if (this.state === 'shot') {
      const shot = this.shot;
      shot.elapsed += dt;
      // A rimmed shot gets a short roll window so a ball that clips the rim
      // and drops through can still be counted correctly.
      if (shot.scorePending && !shot.scored && shot.elapsed >= shot.scoreAt) {
        this.awardScore(game);
      }
      if (
        shot.rimHit &&
        !shot.scored &&
        shot.rimHitAt != null &&
        shot.elapsed - shot.rimHitAt > 0.55
      ) {
        game?.onShotLoose?.(this, shot);
        this.shot = null;
        this.state = 'loose';
        this.outFlag = false;
        return;
      }
    } else if (this.state === 'pass') {
      this.pass.elapsed += dt;
      this.checkPass(dt, game);
    } else if (this.state === 'loose' || this.state === 'tip') {
      game?.tryPickupBall?.(this);
    }

    // silence
    if (this.state !== 'held' && this.state !== 'dribble') {
      // out of bounds when it touches the floor outside the lines
      if (
        !this.outFlag &&
        this.pos.y <= this.radius + 0.02 &&
        (Math.abs(this.pos.x) > COURT.halfL + 0.02 || Math.abs(this.pos.z) > COURT.halfW + 0.02)
      ) {
        this.outFlag = true;
        game?.onBallOut?.(this, this.pos.clone());
      }
    }
  }

  handleCollisions(dt, prevY, _prevY2, game) {
    const R = this.radius;
    const rimY = COURT.rimHeight;
    const rimX = COURT.rimX;
    const sign = this.shot?.hoopSign ?? (this.pos.x >= 0 ? 1 : -1);

    // --- score detection -------------------------------------------------
    // 1) The ball must cross the rim plane *inside* the opening. We queue the
    //    score here (using the actual crossing point) and let the ball fall a
    //    few centimetres into the net before updating the scoreboard, so the
    //    points and net animation visibly match.
    // 2) A separate roll-in sensor handles a shot that clips the iron and then
    //    drops through the net during the rim-roll window.
    const netY = rimY - 0.24;
    const hx = sign * rimX;
    const netHoriz = Math.hypot(this.pos.x - hx, this.pos.z);
    const cleanRadius = COURT.rimRadius - R * 0.8;
    const rollRadius = COURT.rimRadius - R * 0.15;
    const shot = this.shot;
    if (
      this.state === 'shot' &&
      shot &&
      !shot.scored &&
      !shot.scorePending &&
      this.vel.y < 0 &&
      prevY > rimY &&
      this.pos.y <= rimY &&
      netHoriz < cleanRadius
    ) {
      shot.scorePending = true;
      shot.scoreAt = shot.elapsed + 0.06;
      shot.scoredAtY = rimY;
      shot.scoredHoriz = netHoriz;
      shot.scoredRadius = cleanRadius;
    }
    if (
      this.state === 'shot' &&
      shot &&
      !shot.scored &&
      !shot.scorePending &&
      shot.rimHit &&
      this.vel.y < 0 &&
      prevY > netY &&
      this.pos.y <= netY &&
      netHoriz < rollRadius
    ) {
      shot.scoredAtY = this.pos.y;
      shot.scoredHoriz = netHoriz;
      shot.scoredRadius = rollRadius;
      this.awardScore(game);
    }

    // --- backboard collision
    const boardFace = sign * COURT.backboardX;
    const boardZ = 0.915 + R;
    if (
      Math.abs(this.pos.z) < boardZ &&
      this.pos.y > COURT.backboardBottom - R &&
      this.pos.y < COURT.backboardTop + R
    ) {
      if (sign > 0) {
        if (this.pos.x + R > boardFace && this.pos.x < boardFace + 0.3 && this.vel.x > 0) {
          this.pos.x = boardFace - R;
          // Kick the rebound back toward the lane instead of straight down.
          this.vel.x = -Math.max(2.3, Math.abs(this.vel.x) * 0.68);
          this.vel.y *= 0.86;
          this.vel.z = this.vel.z * 0.7 + (0 - this.pos.z) * 0.24;
          if (this.shot) this.shot.boardHit = true;
          game?.onBoardHit?.(this);
        }
      } else {
        if (this.pos.x - R < boardFace && this.pos.x > boardFace - 0.3 && this.vel.x < 0) {
          this.pos.x = boardFace + R;
          this.vel.x = Math.max(2.3, Math.abs(this.vel.x) * 0.68);
          this.vel.y *= 0.86;
          this.vel.z = this.vel.z * 0.7 + (0 - this.pos.z) * 0.24;
          if (this.shot) this.shot.boardHit = true;
          game?.onBoardHit?.(this);
        }
      }
    }

    // --- rim collision (a shot flagged as a make is guided cleanly through)
    const making = this.shot?.scored || this.shot?.willMake;
    if (!making) {
      const hx = sign * rimX;
      const dx = this.pos.x - hx;
      const dz = this.pos.z;
      const horiz = Math.hypot(dx, dz);
      if (horiz > 1e-5) {
        const nx = dx / horiz;
        const nz = dz / horiz;
        const closestX = hx + nx * COURT.rimRadius;
        const closestZ = nz * COURT.rimRadius;
        const diffX = this.pos.x - closestX;
        const diffY = this.pos.y - rimY;
        const diffZ = this.pos.z - closestZ;
        const dist = Math.hypot(diffX, diffY, diffZ);
        const minDist = R + COURT.rimTube;
        if (dist < minDist && Math.abs(this.pos.y - rimY) < 0.3) {
          const inv = 1 / Math.max(dist, 1e-5);
          const nX = diffX * inv;
          const nY = diffY * inv;
          const nZ = diffZ * inv;
          this.pos.x += nX * (minDist - dist);
          this.pos.y += nY * (minDist - dist);
          this.pos.z += nZ * (minDist - dist);
          const vn = this.vel.x * nX + this.vel.y * nY + this.vel.z * nZ;
          if (vn < 0) {
            const e = 0.42;
            this.vel.x -= (1 + e) * vn * nX;
            this.vel.y -= (1 + e) * vn * nY;
            this.vel.z -= (1 + e) * vn * nZ;
          }
          this.vel.multiplyScalar(0.975);
          if (this.shot && !this.shot.willMake) {
            // Favour live rebounds off the front/side iron over out-of-bounds.
            // Push the ball back toward the lane and kill sideline drift.
            this.vel.x = -sign * Math.max(1.7, Math.abs(this.vel.x) * 0.45);
            this.vel.z = this.vel.z * 0.48 + (0 - this.pos.z) * 0.22;
          }
          if (this.shot) {
            if (!this.shot.rimHit) game?.onRimHit?.(this);
            this.shot.rimHit = true;
            if (this.shot.rimHitAt == null) this.shot.rimHitAt = this.shot.elapsed;
          }
        }
      }
    }

    // --- floor
    if (this.pos.y < R) {
      this.pos.y = R;
      if (this.vel.y < -0.25) {
        game?.onBallBounce?.(this, Math.min(1, -this.vel.y / 8), 'floor');
      }
      this.vel.y = -this.vel.y * 0.72;
      this.vel.x *= 0.94;
      this.vel.z *= 0.94;
      this.spin.multiplyScalar(0.85);
      if (Math.abs(this.vel.y) < 0.55) this.vel.y = 0;
      if (this.vel.lengthSq() < 0.02) {
        this.vel.set(0, 0, 0);
      }
      // if a shot has come down without hitting rim, it's now a live rebound
      if (this.state === 'shot' && this.shot && !this.shot.scored && this.shot.elapsed > 0.3) {
        const sd = this.shot;
        game?.onShotLoose?.(this, sd);
        this.shot = null;
        this.state = 'loose';
        this.outFlag = false;
      }
    }

    // rolling friction
    if (this.pos.y <= R + 0.002 && this.vel.y === 0) {
      const f = Math.exp(-0.9 * dt);
      this.vel.x *= f;
      this.vel.z *= f;
    }

    // ceiling safety
    if (this.pos.y > 13) {
      this.pos.y = 13;
      this.vel.y = Math.min(0, this.vel.y);
    }
  }

  checkPass(dt, game) {
    const p = this.pass;
    if (!p) return;
    const receiver = p.receiver;
    if (!receiver) {
      this.state = 'loose';
      return;
    }
    // interception window: defenders close to the ball line
    if (p.canIntercept && p.elapsed > 0.06 && p.elapsed < p.t + 0.25) {
      const opp = game?.findInterceptCandidate?.(this, p.fromTeam);
      if (opp) {
        p.intercepted = true;
        p.canIntercept = false;
        this.setLoose(this.pos.clone(), this.vel.clone().multiplyScalar(0.15), opp);
        this.vel.set((Math.random() - 0.5) * 2, 1.2, (Math.random() - 0.5) * 2);
        game?.onPassIntercepted?.(this, opp, receiver);
        return;
      }
    }
    const dx = receiver.pos.x + receiver.vel.x * 0.08 - this.pos.x;
    const dz = receiver.pos.z + receiver.vel.z * 0.08 - this.pos.z;
    const horiz = Math.hypot(dx, dz);
    const chestY = receiver.pos.y + 1.35;
    if (
      p.elapsed > 0.1 &&
      horiz < 1.0 &&
      this.pos.y < chestY + 1.0 &&
      this.pos.y > 0.2
    ) {
      this.state = 'held';
      this.owner = receiver;
      this.shot = null;
      this.pass = null;
      this.vel.set(0, 0, 0);
      receiver.hasBall = true;
      receiver.onGainBall();
      this.lastTouch = receiver;
      this.lastTouchTeam = receiver.team;
      game?.onPassComplete?.(this, receiver, p);
      return;
    }
    // receiver failed to gather: live ball
    if (p.elapsed > p.t + 0.55 || this.pos.y < this.radius + 0.03) {
      if (this.state === 'pass') {
        this.state = 'loose';
        this.outFlag = false;
        this.pass = null;
        game?.onPassLoose?.(this, p);
      }
    }
  }

  // For the shot decision: check whether ball is still a live shot.
  get isShotInAir() {
    return this.state === 'shot';
  }
}
