// Team AI: spacing, cuts, drives, pick-and-roll reads, man defense with help,
// closeouts, steals, box-outs and rebounds. The human team's off-ball players
// use the same brain, only the controlled player is skipped.
import { COURT } from '../game/constants.js';
import { clamp, chance, rand, dist2D } from '../utils/math.js';

const ROLE_SPOT = {
  PG: { wing: 7.4, corner: 5.8, block: 0 },
  SG: { wing: 5.4, corner: 6.6, block: 0 },
  SF: { wing: 5.8, corner: 6.8, block: 0 },
  PF: { wing: 6.2, corner: 6.4, block: 2.2 },
  C: { wing: 4.8, corner: 2.4, block: 1.6 },
};

function attackOf(team) {
  return team.id === 'home' ? 1 : -1;
}

export class AI {
  constructor(game) {
    this.game = game;
    this.assignments = new Map();
    this.lastPossession = null;
    this.assignmentTimer = 0;
    this.lastBallOwner = null;
    this.screenTimer = 0;
  }

  init() {
    for (const p of this.game.allPlayers) {
      p.ai = {
        think: rand(this.game.rng, 0, 0.3),
        spot: null,
        stealCd: rand(this.game.rng, 0.2, 1.4),
        jumpCd: 0,
        cutTimer: rand(this.game.rng, 1.5, 4),
        cut: 0,
        drive: 0,
        passCd: 0,
        screenCd: rand(this.game.rng, 2, 5),
        screen: 0,
        roll: 0,
        kickCd: 0,
        offScreen: 0,
        target: { x: 0, z: 0 },
        mode: 'spot',
        rebounding: false,
        lastAction: 0,
      };
    }
  }

  resetAll() {
    for (const p of this.game.allPlayers) {
      if (!p.ai) continue;
      p.ai.think = rand(this.game.rng, 0.05, 0.3);
      p.ai.drive = 0;
      p.ai.holdTime = 0;
      p.ai.spot = null;
      p.ai.spotTimer = 0;
      p.ai.cut = 0;
      p.ai.screen = 0;
      p.ai.roll = 0;
      p.ai.kickCd = 0;
      p.ai.offScreen = 0;
      p.input.set(0, 0);
      p.sprint = false;
    }
    this.lastPossession = null;
    this.assignmentTimer = 0;
  }

  resetPlayerAI(p) {
    if (!p.ai) return;
    p.ai.think = rand(this.game.rng, 0, 0.2);
    p.ai.spot = null;
    p.ai.cut = 0;
    p.ai.drive = 0;
    p.ai.screen = 0;
    p.ai.mode = 'spot';
    p.ai.rebounding = false;
    p.input.set(0, 0);
    p.sprint = false;
  }

  update(dt) {
    const g = this.game;
    if (g.state !== 'live') {
      for (const p of g.allPlayers) {
        if (p !== g.controlled) {
          p.input.set(0, 0);
          p.sprint = false;
        }
      }
      return;
    }

    this.updateAssignments(dt);

    for (const team of Object.values(g.teams)) {
      const isDefense = g.possession !== team.id;
      const defending = g.possession !== team.id && g.possession !== null;
      for (const p of team.players) {
        if (p === g.controlled) continue;
        this.updatePlayer(p, dt, team, { isDefense: defending });
      }
    }

    // ball in flight / loose: everyone reacts
    if (g.ball.state === 'loose' || g.ball.state === 'tip') {
      this.chaseLooseBall(dt);
    } else if (g.ball.state === 'shot') {
      this.reboundSetup(dt);
    }
  }

  updateAssignments(dt) {
    const g = this.game;
    this.assignmentTimer -= dt;
    const possessionChanged = g.possession !== this.lastPossession;
    const ownerChanged = g.ball.owner !== this.lastBallOwner;
    if (!possessionChanged && !ownerChanged && this.assignmentTimer > 0) return;
    this.assignmentTimer = 0.7;
    this.lastPossession = g.possession;
    this.lastBallOwner = g.ball.owner;

    if (!g.possession) {
      this.assignments.clear();
      return;
    }
    const offense = g.teams[g.possession];
    const defense = g.teams[g.possession === 'home' ? 'away' : 'home'];
    if (!offense) return;
    const handler = g.ball.owner;
    const remaining = [...offense.players];
    const result = new Map();
    if (handler && handler.team === offense) {
      let best = null;
      let bestD = 1e9;
      for (const d of defense.players) {
        const dist = dist2D(d.pos.x, d.pos.z, handler.pos.x, handler.pos.z);
        if (dist < bestD) {
          bestD = dist;
          best = d;
        }
      }
      if (best) {
        result.set(best, handler);
        const idx = remaining.indexOf(handler);
        if (idx >= 0) remaining.splice(idx, 1);
      }
      const defs = defense.players.filter((d) => d !== best);
      for (const d of defs) {
        let target = null;
        let td = 1e9;
        for (const o of remaining) {
          const dd = dist2D(d.pos.x, d.pos.z, o.pos.x, o.pos.z);
          if (dd < td) {
            td = dd;
            target = o;
          }
        }
        if (target) {
          result.set(d, target);
          const idx = remaining.indexOf(target);
          if (idx >= 0) remaining.splice(idx, 1);
        }
      }
    } else {
      // loose assignment by role/position
      const defs = [...defense.players];
      for (const o of remaining) {
        let best = null;
        let bd = 1e9;
        for (const d of defs) {
          const dd = dist2D(d.pos.x, d.pos.z, o.pos.x, o.pos.z);
          if (dd < bd) {
            bd = dd;
            best = d;
          }
        }
        if (best) {
          result.set(best, o);
          defs.splice(defs.indexOf(best), 1);
        }
      }
    }
    this.assignments = result;
  }

  updatePlayer(p, dt, team, { isDefense }) {
    const g = this.game;
    const ai = p.ai;
    ai.think -= dt;
    ai.stealCd -= dt;
    ai.jumpCd -= dt;
    ai.passCd -= dt;
    ai.cutTimer -= dt;
    ai.screenCd -= dt;
    ai.kickCd = Math.max(0, ai.kickCd - dt);

    if (!p.hasBall) {
      ai.holdTime = 0;
      if (ai.drive > 0) ai.drive = 0;
      if (ai.spot && g.ball.state !== 'shot') ai.spot = null;
    }

    if (p.action?.type === 'shoot' || p.action?.type === 'pass' || p.action?.type === 'steal') {
      p.input.set(0, 0);
      p.sprint = false;
      return;
    }

    // If a pass is coming my way, hold the spot / meet the ball instead of
    // drifting to a spacing spot.
    if (g.ball.state === 'pass' && g.ball.pass?.receiver === p) {
      const target = g.ball.pass.target;
      if (target) this.steer(p, target.x, target.z, true, 0.9);
      else {
        p.input.set(0, 0);
        p.sprint = false;
      }
      return;
    }

    if (isDefense) {
      this.defend(p, dt, team);
    } else if (p.hasBall) {
      this.offenseBallHandler(p, dt, team);
    } else {
      this.offenseOffBall(p, dt, team);
    }
  }

  // -------------------------------------------------------------------------
  // Offense
  // -------------------------------------------------------------------------
  hoopFor(team) {
    return { x: attackOf(team) * COURT.rimX, z: 0 };
  }

  offenseOffBall(p, dt, team) {
    const g = this.game;
    const ai = p.ai;
    const attack = attackOf(team);
    const hoop = this.hoopFor(team);
    const ball = g.ball.pos;
    const handler = g.ball.owner;
    const role = ROLE_SPOT[p.role] || ROLE_SPOT.SF;
    const ballSide = ball.z >= 0 ? 1 : -1;
    const handlerX = handler ? handler.pos.x : ball.x;

    // Transition: run lanes if the ball is ahead and we're behind
    const handlerSpeed = handler ? Math.hypot(handler.vel.x, handler.vel.z) : 0;
    const transition =
      handler &&
      handler.pos.x * attack > 1.5 &&
      handlerSpeed > 5.0;

    // Fast-break lanes: rim runner, wings and trailers.
    if (g.fastBreak?.teamId === team.id) {
      const laneZ =
        p.role === 'PG' ? -1.6 : p.role === 'SG' ? 5.6 : p.role === 'SF' ? -5.6 : p.role === 'PF' ? 2.6 : -2.6;
      this.steer(
        p,
        hoop.x - attack * (p.role === 'PG' ? 2.4 : p.role === 'PF' || p.role === 'C' ? 1.1 : 2.0),
        laneZ + (handler ? handler.pos.z * 0.15 : 0),
        true,
        1.05
      );
      return;
    }

    // Rebounding after a shot
    if (g.ball.state === 'shot') {
      if (p.role === 'PF' || p.role === 'C') {
        this.steer(p, hoop.x - attack * 2.2 + rand(g.rng, -0.6, 0.6), rand(g.rng, -1.4, 1.4), 0.9);
      } else {
        this.steer(p, hoop.x - attack * 6.0, p.pos.z, 0.5);
      }
      return;
    }

    // A called screen: hold the on-ball defender, then roll hard to the rim.
    if (ai.screen > 0) {
      ai.screen -= dt;
      const screener = g.ball.owner;
      const defender = screener ? this.nearestOpponent(screener) : null;
      if (defender) {
        const tx = (screener.pos.x + defender.pos.x) / 2;
        const tz = (screener.pos.z + defender.pos.z) / 2;
        this.steer(p, tx, tz, false, 0.95);
        if (ai.screen <= 0) {
          ai.roll = 1.5;
          g.logEvent?.('screenRoll', { player: p.name });
        }
        return;
      }
    }
    if (ai.roll > 0) {
      ai.roll -= dt;
      this.steer(p, hoop.x - attack * 1.0, clamp(p.pos.z * 0.35, -2.4, 2.4), true, 1.05);
      return;
    }

    let target;
    const ballInPaint = Math.abs(ball.z) < 2.6 && handlerX * attack > 7.2;
    if (ballInPaint) {
      // clear the lane, spot up
      target = {
        x: hoop.x - attack * rand(g.rng, 4.8, 6.6),
        z: ballSide * rand(g.rng, 4.5, 6.5),
      };
    } else if (transition) {
      target = {
        x: hoop.x - attack * rand(g.rng, 1.5, 3.4),
        z: ballSide * rand(g.rng, 3.2, 6.2),
      };
    } else {
      const spot =
        p.role === 'PG'
          ? { x: hoop.x - attack * 8.2, z: -ballSide * 1.6 }
          : p.role === 'SG'
            ? { x: hoop.x - attack * 5.2, z: ballSide * 5.9 }
            : p.role === 'SF'
              ? { x: hoop.x - attack * (handlerX * attack > 3 ? 6.0 : 1.3), z: -ballSide * 6.75 }
              : p.role === 'PF'
                ? { x: hoop.x - attack * 6.0, z: -ballSide * 2.9 }
                : { x: hoop.x - attack * 1.6, z: ballSide * 2.0 };
      target = spot;
      // cut to the rim occasionally when the defender falls asleep
      const defender = this.assignments.get(p);
      if (ai.cutTimer <= 0 && ai.cut <= 0) {
        ai.cutTimer = rand(g.rng, 3.4, 6.5);
        if (defender && dist2D(defender.pos.x, defender.pos.z, p.pos.x, p.pos.z) > 1.7) {
          ai.cut = rand(g.rng, 0.9, 1.5);
        }
      }
      if (ai.cut > 0) {
        ai.cut -= dt;
        target = { x: hoop.x - attack * rand(g.rng, 0.9, 2.0), z: rand(g.rng, -1.4, 1.4) };
        if (ai.cut <= 0) ai.cutTimer = rand(g.rng, 3, 6);
      }
      // keep out of the paint (3 second rule)
      if (g.paintTimers?.get(p) > 1.6) {
        target = { x: hoop.x - attack * 6.5, z: ballSide * 4.5 };
      }
    }

    // spacing: don't stand inside a teammate
    target = this.spreadTarget(p, target);
    const dist = dist2D(p.pos.x, p.pos.z, target.x, target.z);
    this.steer(p, target.x, target.z, dist > 3.5 && p.stamina > 0.3 ? 1 : 0, 0.9);
  }

  offenseBallHandler(p, dt, team) {
    const g = this.game;
    const ai = p.ai;
    const attack = attackOf(team);
    const hoop = this.hoopFor(team);
    const dist = dist2D(p.pos.x, p.pos.z, hoop.x, 0);

    // Inbounder: get the ball in before running any offense. Never shoot from
    // the inbound spot; look for an open teammate and make the pass.
    if (g.inboundPassRequired && g.inbounder === p) {
      if (!p.action && ai.passCd <= 0) {
        const target = g.findBestPassTarget(p);
        if (target) {
          g.requestPass(p, target);
          ai.passCd = 1.2;
          ai.think = 0.5;
          return;
        }
      }
      p.input.set(0, 0);
      p.sprint = false;
      return;
    }
    const defender = this.nearestOpponent(p);
    const defDist = defender ? dist2D(p.pos.x, p.pos.z, defender.pos.x, defender.pos.z) : 99;
    const diff = g.difficulty;
    ai.holdTime = (ai.holdTime || 0) + dt;

    // Leave the paint before the 3-second count becomes a turnover.
    if (g.paintTimers?.get(p) > 1.9) {
      this.steer(p, hoop.x - attack * 5.4, p.pos.z > 0 ? 3.8 : -3.8, 1);
      ai.spot = null;
      return;
    }

    // ----- continue an in-progress drive --------------------------------
    if (ai.drive > 0) {
      ai.drive -= dt;
      const targetZ = clamp(ai.driveZ ?? p.pos.z * 0.4, -4.2, 4.2);
      this.steer(p, hoop.x - attack * 0.85, targetZ, true, 1.05);
      if (dist < 2.9) {
        if (!p.action) {
          g.requestShot(p, {
            ai: true,
            releaseQuality: clamp(rand(g.rng, 0.5, 0.98), 0, 1),
          });
          ai.holdTime = 0;
          ai.spot = null;
        }
        ai.drive = 0;
        return;
      }
      if (ai.drive <= 0) {
        ai.drive = 0;
        ai.think = 0;
        return;
      }
      return;
    }

    // ----- low-frequency decision tick -----------------------------------
    const clock = g.shotClock;
    const pressure = defDist < 1.65;
    const open = defDist > 2.35;
    const lane = this.laneClear(p, hoop);
    const evalShot = g.evaluateShot(p, { releaseQuality: 0.72 });
    const urgency = clock < 5 ? 1 : clock < 9 ? 0.65 : 0;

    if (ai.think > 0) {
      // Keep executing the last movement plan instead of re-rolling a new
      // random target every frame (which used to make the AI wander in circles).
      if (ai.spot) this.steer(p, ai.spot.x, ai.spot.z, false, 0.8);
      else {
        p.input.set(0, 0);
        p.sprint = false;
      }
      return;
    }
    ai.think = (0.18 + rand(g.rng, 0, 0.12)) * diff.aiReact;

    // Fast break: push hard, but reward an open lane runner with a pass.
    if (g.fastBreak?.teamId === team.id) {
      const runner = team.players.find((o) => o !== p && dist2D(o.pos.x, o.pos.z, hoop.x, 0) < 9);
      if (runner && ai.passCd <= 0 && !p.action) {
        const opp = this.openness(runner);
        if (opp > 1.1) {
          g.requestPass(p, runner);
          ai.passCd = 1.2;
          ai.think = 0.4;
          return;
        }
      }
      this.steer(p, hoop.x - attack * 1.2, clamp(p.pos.z * 0.5, -3.5, 3.5), true, 1.1);
      if (dist < 2.8 && !p.action) {
        g.requestShot(p, { ai: true, releaseQuality: rand(g.rng, 0.55, 0.95) });
        ai.holdTime = 0;
      }
      return;
    }

    // Never launch from the backcourt or from logo range with a full clock.
    // Advance under control, look for an outlet, and only then run the half-
    // court action. This prevents the "cross half court and jack it" behavior.
    const frontcourt = p.pos.x * attack > 0.4;
    if (!p.action && clock > 3.2 && (!frontcourt || dist > 9.4)) {
      if (ai.passCd <= 0) {
        const mate = g.findBestPassTarget(p);
        if (mate && dist2D(mate.pos.x, mate.pos.z, hoop.x, 0) < Math.max(4.5, dist - 3)) {
          g.requestPass(p, mate);
          ai.passCd = 1.1;
          ai.think = 0.35;
          g.logEvent?.('advancePass', { from: p.name, to: mate.name });
          return;
        }
      }
      this.steer(p, hoop.x - attack * 7.2, clamp(p.pos.z, -3.4, 3.4), true, 0.92);
      ai.spot = null;
      return;
    }

    // Pick-and-roll: find a screener rolling to the rim.
    if (ai.passCd <= 0 && !p.action) {
      for (const mate of team.players) {
        if (mate === p || mate.ai.roll <= 0) continue;
        const openRoll = this.openness(mate) > 0.9;
        if (openRoll && dist2D(mate.pos.x, mate.pos.z, hoop.x, 0) < 4.4) {
          g.requestPass(p, mate);
          ai.passCd = 1.3;
          ai.think = 0.4;
          g.logEvent?.('pickAndRollPass', { from: p.name, to: mate.name });
          return;
        }
      }
    }

    // ----- call for a pick-and-roll when the defense is on top of us ----
    if (!p.action && ai.screenCd <= 0 && (pressure || (clock < 14 && dist > 7.5))) {
      if (g.callScreen(team.id, p)) {
        ai.screenCd = 7.5;
        ai.think = 0.35;
      }
    }

    // ----- must get a shot up -------------------------------------------
    const inShootingRange = dist <= 9.4;
    const lastSecondHeave = clock < 1.6 && dist < 15;
    const mustShoot =
      (clock < 2.4 && (inShootingRange || lastSecondHeave)) ||
      (clock < 4.8 && inShootingRange && evalShot.quality > 0.16) ||
      (ai.holdTime > 10.5 && dist < 7.2);
    if (!p.action && mustShoot) {
      g.requestShot(p, {
        ai: true,
        releaseQuality: clamp(rand(g.rng, 0.4, 0.92), 0, 1),
      });
      ai.holdTime = 0;
      ai.spot = null;
      return;
    }
    // Stalling too long: force a rim attack rather than a deep heave.
    if (!p.action && (ai.holdTime > 7.8 || clock < 6.5) && dist > 2.5) {
      const side = defender ? (p.pos.z >= defender.pos.z ? 1 : -1) : (p.pos.z >= 0 ? 1 : -1);
      ai.drive = rand(g.rng, 0.9, 1.5);
      ai.driveZ = clamp(p.pos.z + side * rand(g.rng, 1.0, 2.4), -4.4, 4.4);
      ai.spot = null;
      this.steer(p, hoop.x - attack * 0.85, ai.driveZ, true, 1.05);
      return;
    }

    // ----- take a good look ---------------------------------------------
    const shootThreshold = 0.44 - urgency * 0.12;
    if (
      !p.action &&
      dist > 1.55 &&
      dist <= 9.2 &&
      (evalShot.quality > shootThreshold ||
        (open && evalShot.quality > 0.33) ||
        (dist < 4.8 && evalShot.quality > 0.3))
    ) {
      g.requestShot(p, {
        ai: true,
        releaseQuality: clamp(rand(g.rng, 0.45, 0.98), 0, 1),
      });
      ai.holdTime = 0;
      ai.spot = null;
      return;
    }

    // Close to the rim: finish instead of circling.
    if (!p.action && dist < 2.7) {
      g.requestShot(p, {
        ai: true,
        releaseQuality: clamp(rand(g.rng, 0.5, 1), 0, 1),
      });
      ai.holdTime = 0;
      ai.spot = null;
      return;
    }

    // ----- drive-and-kick out of the help defense -----------------------
    if (pressure && ai.kickCd <= 0 && !p.action && dist < 7.5) {
      const target = g.findBestPassTarget(p);
      if (target && this.openness(target) > 1.25) {
        const tp = target.pos;
        const threeSpot = Math.abs(tp.z) > 4.4 || Math.hypot(tp.x - hoop.x, tp.z) > 7.6;
        if (threeSpot) {
          g.requestPass(p, target);
          ai.kickCd = 2.2;
          ai.passCd = 1.1;
          ai.think = 0.45;
          g.logEvent?.('driveKick', { from: p.name, to: target.name });
          return;
        }
      }
    }

    // ----- attack the rim ------------------------------------------------
    const driveUrgency = clock < 9 || ai.holdTime > 5.2 || urgency > 0;
    if (!p.action && dist > 2.5 && (lane || pressure || driveUrgency)) {
      const side = defender ? (p.pos.z >= defender.pos.z ? 1 : -1) : (p.pos.z >= 0 ? 1 : -1);
      ai.drive = rand(g.rng, 0.9, 1.7);
      ai.driveZ = clamp(p.pos.z + side * rand(g.rng, 1.0, 2.4), -4.4, 4.4);
      ai.spot = null;
      this.steer(p, hoop.x - attack * 0.85, ai.driveZ, true, 1.05);
      return;
    }

    // ----- pass out of pressure only when it actually creates an advantage
    if (pressure && ai.passCd <= 0 && !p.action) {
      const target = g.findBestPassTarget(p);
      if (target) {
        const targetOpen = this.openness(target);
        if (targetOpen > 0.9 || (clock < 6 && targetOpen > 0.55)) {
          g.requestPass(p, target);
          ai.passCd = 1.4;
          ai.think = 0.5;
          ai.spot = null;
          return;
        }
      }
    }

    // ----- advance the ball / create a stable perimeter angle -----------
    if (dist > 8.5) {
      this.steer(p, hoop.x - attack * 7.3, clamp(p.pos.z, -3.2, 3.2), true, 0.95);
      ai.spot = null;
      return;
    }

    if (!ai.spot || ai.spotTimer <= 0 || dist2D(p.pos.x, p.pos.z, ai.spot.x, ai.spot.z) < 0.75) {
      const side = defender ? (p.pos.z >= defender.pos.z ? 1 : -1) : (p.pos.z >= 0 ? 1 : -1);
      ai.spot = {
        x: hoop.x - attack * rand(g.rng, 5.2, 7.6),
        z: clamp(side * rand(g.rng, 2.2, 5.3), -6.4, 6.4),
      };
      ai.spotTimer = rand(g.rng, 1.5, 2.6);
    }
    ai.spotTimer -= dt;
    this.steer(p, ai.spot.x, ai.spot.z, false, 0.8);
  }

  laneClear(p, hoop) {
    const g = this.game;
    const dx = hoop.x - p.pos.x;
    const dz = hoop.z - p.pos.z;
    const len = Math.hypot(dx, dz) || 1;
    const nx = dx / len;
    const nz = dz / len;
    for (const o of g.allPlayers) {
      if (o === p || o.team === p.team) continue;
      const rx = o.pos.x - p.pos.x;
      const rz = o.pos.z - p.pos.z;
      const along = rx * nx + rz * nz;
      if (along < 0.2 || along > len + 0.8) continue;
      const lateral = Math.abs(rx * nz - rz * nx);
      if (lateral < 1.15) return false;
    }
    return true;
  }

  spreadTarget(p, target) {
    const g = this.game;
    let tx = target.x;
    let tz = target.z;
    for (const o of g.allPlayers) {
      if (o === p) continue;
      const d = dist2D(tx, tz, o.pos.x, o.pos.z);
      if (d < 1.6) {
        const dx = tx - o.pos.x;
        const dz = tz - o.pos.z;
        const inv = 1 / Math.max(0.2, d);
        tx += dx * inv * 0.55;
        tz += dz * inv * 0.55;
      }
    }
    return {
      x: clamp(tx, -COURT.halfL + 1, COURT.halfL - 1),
      z: clamp(tz, -COURT.halfW + 1, COURT.halfW - 1),
    };
  }

  // -------------------------------------------------------------------------
  // Defense
  // -------------------------------------------------------------------------
  defend(p, dt, team) {
    const g = this.game;
    const ai = p.ai;
    const handler = g.ball.owner;
    // home attacks +X, so home defends the -X basket (and vice versa)
    const basketSign = team.id === 'home' ? -1 : 1;
    const rim = { x: basketSign * COURT.rimX, z: 0 };

    if (!handler) {
      // ball is loose: handled elsewhere
      return;
    }

    const assigned = this.assignments.get(p);
    const isOnBall = assigned === handler || !assigned ? this.isClosestToBall(p) : false;

    if (isOnBall && dist2D(p.pos.x, p.pos.z, handler.pos.x, handler.pos.z) < 6.0) {
      // stay between the ball and our rim
      const dx = rim.x - handler.pos.x;
      const dz = rim.z - handler.pos.z;
      const len = Math.hypot(dx, dz) || 1;
      const targetX = handler.pos.x + (dx / len) * 1.05;
      const targetZ = handler.pos.z + (dz / len) * 1.05;
      const dist = dist2D(p.pos.x, p.pos.z, targetX, targetZ);
      this.steer(p, targetX, targetZ, dist > 1.8, 1.0);

      // bite on a pump fake / contest a real shot
      const dOnBall = dist2D(p.pos.x, p.pos.z, handler.pos.x, handler.pos.z);
      if (handler.action?.type === 'pumpfake' && ai.jumpCd <= 0 && dOnBall < 2.1 && chance(g.rng, 0.55)) {
        g.requestJump(p);
        ai.jumpCd = 1.35;
      }
      if (
        handler.action?.type === 'shoot' &&
        !handler.action.released &&
        dOnBall < 2.6 &&
        !p.jumping
      ) {
        p.setContest(true);
        if (ai.jumpCd <= 0 && dOnBall < 1.9 && chance(g.rng, 0.6)) {
          g.requestJump(p);
          ai.jumpCd = 1.8;
        }
      } else if (handler.action?.type !== 'pumpfake' && !p.jumping) {
        p.setContest(false);
      }

      // poke at the ball
      if (ai.stealCd <= 0 && !handler.action && dist2D(p.pos.x, p.pos.z, handler.pos.x, handler.pos.z) < 1.35) {
        ai.stealCd = rand(g.rng, 1.6, 3.4) / g.difficulty.aiReact;
        if (chance(g.rng, 0.3 * g.difficulty.aiSteal)) {
          g.requestSteal(p);
        }
      }
      return;
    }

    const man = assigned || this.nearestOpponent(p);
    if (!man) {
      this.steer(p, rim.x * 0.4, 0, 0, 0.8);
      return;
    }

    const ball = g.ball.pos;
    const help = g.possession === 'home' ? g.teams.home : g.teams.away;
    const handlerInPaint = handler && Math.abs(handler.pos.z) < 3.0 && Math.abs(handler.pos.x) > COURT.ftX - 1;
    const manInPaint = Math.abs(man.pos.z) < 2.6 && Math.abs(man.pos.x) > COURT.ftX - 1;

    // Deny / help position
    let tx = man.pos.x;
    let tz = man.pos.z;
    // shade toward the rim
    const dx = rim.x - man.pos.x;
    const dz = rim.z - man.pos.z;
    const len = Math.hypot(dx, dz) || 1;
    tx += (dx / len) * 1.25;
    tz += (dz / len) * 1.25;
    // sag toward the ball
    const bx = ball.x - man.pos.x;
    const bz = ball.z - man.pos.z;
    const bl = Math.hypot(bx, bz) || 1;
    tx += (bx / bl) * 0.45;
    tz += (bz / bl) * 0.45;

    const rimDist = handler ? dist2D(handler.pos.x, handler.pos.z, rim.x, rim.z) : 99;
    const helpNeeded = handlerInPaint || (handler && rimDist < 5.8 && handler.hasBall);
    if (helpNeeded && !manInPaint) {
      // help wall between the rim and the ball, one pass away
      tx = rim.x + (handler.pos.x - rim.x) * 0.45;
      tz = clamp(handler.pos.z * 0.55, -2.6, 2.6);
    }
    if (manInPaint) {
      // front the post (stand on the ball side)
      tx = man.pos.x + (ball.x > man.pos.x ? -0.7 : 0.7);
      tz = man.pos.z;
    }
    this.steer(p, tx, tz, false, 0.95);
  }

  isClosestToBall(p) {
    const g = this.game;
    const target = g.ball.owner ? g.ball.owner.pos : g.ball.pos;
    for (const o of g.allPlayers) {
      if (o.team !== p.team || o === p) continue;
      if (dist2D(o.pos.x, o.pos.z, target.x, target.z) < dist2D(p.pos.x, p.pos.z, target.x, target.z) - 0.05) return false;
    }
    return true;
  }

  nearestOpponent(p) {
    const g = this.game;
    let best = null;
    let bd = 1e9;
    for (const o of g.allPlayers) {
      if (o.team === p.team) continue;
      const d = dist2D(p.pos.x, p.pos.z, o.pos.x, o.pos.z);
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    return best;
  }

  openness(p) {
    const g = this.game;
    let best = 99;
    for (const o of g.allPlayers) {
      if (o.team === p.team) continue;
      const d = dist2D(p.pos.x, p.pos.z, o.pos.x, o.pos.z);
      if (d < best) best = d;
    }
    return best;
  }

  // -------------------------------------------------------------------------
  // Loose ball / rebounds
  // -------------------------------------------------------------------------
  chaseLooseBall(dt) {
    const g = this.game;
    const ball = g.ball;
    const players = [...g.allPlayers].filter((p) => p !== g.controlled);
    players.sort(
      (a, b) =>
        dist2D(a.pos.x, a.pos.z, ball.pos.x, ball.pos.z) -
        dist2D(b.pos.x, b.pos.z, ball.pos.x, ball.pos.z)
    );
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      const dist = dist2D(p.pos.x, p.pos.z, ball.pos.x, ball.pos.z);
      if (i < 2 || dist < 2.2) {
        const lead = ball.pos;
        this.steer(p, lead.x, lead.z, dist > 1.8, 1);
        if (dist < 2.4 && ball.pos.y < 2.8 && ball.vel.y < 0.1 && p.jumpCd <= 0 && ball.pos.y > 1.3) {
          g.requestJump(p);
          p.ai.jumpCd = 1.2;
        }
      } else if (g.possession) {
        const team = p.team;
        const attack = attackOf(team);
        const rim = this.hoopFor(team);
        this.steer(p, rim.x - attack * 5.5, p.pos.z > 0 ? 3.2 : -3.2, false, 0.8);
      }
    }
  }

  reboundSetup(dt) {
    const g = this.game;
    const ball = g.ball;
    if (!ball.shot) return;
    for (const p of g.allPlayers) {
      if (p === g.controlled) continue;
      const team = p.team;
      const attacking = g.possession === team.id;
      const atkSign = attackOf(team);
      const rim = attacking
        ? { x: atkSign * COURT.rimX, z: 0 }
        : { x: -atkSign * COURT.rimX, z: 0 };
      if (attacking) {
        if (p.role === 'PF' || p.role === 'C') {
          this.steer(p, rim.x - atkSign * 1.2, p.pos.z > 0 ? 1.0 : -1.0, false, 0.85);
        } else {
          this.steer(p, rim.x - atkSign * 5.0, p.pos.z, false, 0.6);
        }
      } else {
        // box out: stay between our man and the rim
        const man = this.assignments.get(p);
        if (man) {
          this.steer(p, (man.pos.x + rim.x) / 2, (man.pos.z + rim.z) / 2, false, 0.9);
        } else {
          this.steer(p, rim.x - atkSign * 0.3, 0, false, 0.8);
        }
      }
      // jump for the board as the ball comes down
      if (
        p.ai.jumpCd <= 0 &&
        ball.pos.y < 3.3 &&
        ball.pos.y > 1.6 &&
        ball.vel.y < -1 &&
        dist2D(p.pos.x, p.pos.z, ball.pos.x, ball.pos.z) < 2.0
      ) {
        g.requestJump(p);
        p.ai.jumpCd = 1.2;
      }
    }
  }

  // -------------------------------------------------------------------------
  steer(p, tx, tz, sprint = false, speedScale = 1) {
    const g = this.game;
    // Once the offense is established in the frontcourt, never voluntarily
    // dribble back over the half-court line.
    if (g.frontcourtEstablished && p.hasBall) {
      const atk = attackOf(p.team);
      if (tx * atk < 1.0) tx = 1.0 * atk;
    }
    let dx = tx - p.pos.x;
    let dz = tz - p.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.18) {
      p.input.set(0, 0);
      p.sprint = false;
      return;
    }
    // avoid teammates/opponents
    for (const o of g.allPlayers) {
      if (o === p) continue;
      const ox = p.pos.x - o.pos.x;
      const oz = p.pos.z - o.pos.z;
      const od = Math.hypot(ox, oz);
      if (od < 1.05 && od > 0.001) {
        dx += (ox / od) * (1.05 - od) * 1.6;
        dz += (oz / od) * (1.05 - od) * 1.6;
      }
    }
    const len = Math.hypot(dx, dz) || 1;
    const mag = clamp((dist / 1.7) * speedScale, 0.22, 1);
    p.input.set((dx / len) * mag, (dz / len) * mag);
    p.sprint = sprint && p.stamina > 0.18 && dist > 1.4;
  }
}
