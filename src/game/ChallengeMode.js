// ---------------------------------------------------------------------------
// Single-player challenge modes: three-point contest, dunk contest and 1v1.
// These reuse the normal ball/player physics but replace the 5v5 clock/rules
// with a compact, repeatable scoring loop.
// ---------------------------------------------------------------------------
import * as THREE from 'three';
import { COURT } from './constants.js';
import { clamp, dist2D } from '../utils/math.js';

const LABELS = {
  three: '三分大赛',
  dunk: '扣篮大赛',
  one: '1v1 单挑',
};

const HINTS = {
  three: '五个三分点 · 60 秒 · 在三分线外出手',
  dunk: '45 秒 / 5 次机会 · 冲刺到篮下完成扣篮',
  one: '60 秒 · 先得到 11 分 · 一名防守者',
};

export class ChallengeMode {
  constructor(game, type) {
    this.game = game;
    this.type = LABELS[type] ? type : 'three';
    this.hoopX = COURT.rimX;
    this.shooter = game.teams.home.players[0];
    this.defender = game.teams.away.players[0];
    this.spots = [
      { x: 6.5, z: 6.8 },
      { x: 8.15, z: 5.8 },
      { x: 5.5, z: 0 },
      { x: 8.15, z: -5.8 },
      { x: 6.5, z: -6.8 },
    ];
    this.ch = {
      type: this.type,
      label: LABELS[this.type],
      hint: HINTS[this.type],
      timeLeft: this.type === 'dunk' ? 45 : 60,
      attempts: 0,
      makes: 0,
      score: 0,
      target: this.type === 'one' ? 11 : null,
      spotIndex: 0,
      awaiting: 0,
      last: null,
      finished: false,
      endAfter: false,
    };
  }

  start() {
    const g = this.game;
    g.state = 'challenge';
    g.possession = 'home';
    g.frontcourtEstablished = true;
    g.backcourtTimer = 0;
    g.shotClock = 24;
    g.shotClockExpired = false;
    g.shotClockViolated = false;
    g.inboundPassRequired = false;
    g.inbounder = null;
    g.inboundCountdown = 0;
    g.ball.mesh.visible = true;
    g.ball.shadow.visible = true;
    g.cameraRig?.setMode?.('third');

    for (const p of g.allPlayers) {
      p.root.visible = false;
      p.tag.visible = false;
      p.marker.visible = false;
      p.chevron.visible = false;
      p.hasBall = false;
      p.action = null;
      p.charging = false;
      p.setContest(false);
      p.setBoxOut(false);
      p.setChargeStance(false);
      p.setPosition(-30, -30);
    }

    this.shooter.root.visible = true;
    this.shooter.tag.visible = false;
    this.defender.root.visible = this.type === 'one';
    this.defender.tag.visible = false;

    g.setControlled(this.shooter);
    g.updatePlayerFlags();
    this.shooter.marker.visible = true;
    this.shooter.chevron.visible = true;

    this.resetAttempt(true);
    g.ui?.showChallengeHud?.(this.snapshot());
    g.ui?.toast?.(`${this.ch.label}开始`, 'info', this.ch.hint);
    g.app.arena?.setExcitement?.(0.45);
    return this;
  }

  get isOne() {
    return this.type === 'one';
  }

  snapshot() {
    const c = this.ch;
    return {
      type: c.type,
      label: c.label,
      hint: c.hint,
      timeLeft: Math.max(0, c.timeLeft),
      attempts: c.attempts,
      makes: c.makes,
      score: c.score,
      target: c.target,
      last: c.last,
      finished: c.finished,
    };
  }

  resetAttempt(initial = false) {
    const g = this.game;
    const c = this.ch;
    c.awaiting = 0;
    c.endAfter = false;
    this.shooter.action = null;
    this.shooter.state = 'dribble';
    this.shooter.hasBall = true;
    this.shooter.stamina = 1;
    this.shooter.setContest(false);
    this.shooter.setBoxOut(false);
    this.shooter.setChargeStance(false);
    let spot;
    if (this.type === 'three') {
      spot = this.spots[c.spotIndex % this.spots.length];
    } else if (this.type === 'dunk') {
      spot = { x: 7.2, z: 3.6 };
    } else {
      spot = { x: 5.4, z: 0 };
    }
    this.shooter.setPosition(spot.x, spot.z);
    this.shooter.faceToward(this.hoopX, 0, true);
    this.shooter.vel.set(0, 0, 0);

    g.ball.reset(new THREE.Vector3(spot.x, 1.25, spot.z));
    g.ball.giveTo(this.shooter);
    g.ball.state = 'dribble';
    g.ball.vel.set(0, 0, 0);
    g.setControlled(this.shooter);
    g.state = 'challenge';
    g.possession = 'home';
    g.frontcourtEstablished = true;
    g.backcourtTimer = 0;

    if (this.isOne) {
      this.defender.root.visible = true;
      this.defender.setPosition(spot.x + 1.9, 0);
      this.defender.faceToward(spot.x, spot.z, true);
      this.defender.action = null;
      this.defender.state = 'defense';
      this.defender.vel.set(0, 0, 0);
      this.defender.stamina = 1;
      this.defender.setContest(false);
    }
    g.updatePlayerFlags();
    this.shooter.marker.visible = true;
    this.shooter.chevron.visible = true;
    this.shooter.tag.visible = false;
    g.ui?.updateChallengeHud?.(this.snapshot());
    if (!initial) {
      g.ui?.toast?.(
        this.type === 'three' ? `三分点 ${(c.spotIndex % 5) + 1} / 5` : '准备下一次',
        'info'
      );
    }
  }

  update(dt) {
    const g = this.game;
    const c = this.ch;
    if (c.finished) return;
    c.timeLeft -= dt;
    if (c.timeLeft <= 0) {
      this.finish('time');
      return;
    }

    if (c.awaiting > 0) {
      c.awaiting -= dt;
      this.updateActors(dt);
      g.ball.update(dt, g);
      if (c.awaiting <= 0) {
        if (c.endAfter) this.finish('target');
        else if (this.type === 'dunk' && c.attempts >= 5) this.finish('attempts');
        else {
          if (this.type === 'three') c.spotIndex++;
          this.resetAttempt();
        }
      }
      return;
    }

    g.updateUserInput(dt);
    if (this.isOne) this.updateDefender(dt);
    this.updateActors(dt);
    g.updatePendingActions(dt);
    g.ball.update(dt, g);
  }

  updateActors(dt) {
    const g = this.game;
    this.shooter.update(dt, g);
    if (this.isOne) this.defender.update(dt, g);
  }

  updateDefender(dt) {
    const g = this.game;
    const d = this.defender;
    const s = this.shooter;
    const toHoop = new THREE.Vector3(this.hoopX - s.pos.x, 0, -s.pos.z);
    const len = toHoop.length() || 1;
    toHoop.multiplyScalar(1 / len);
    const target = new THREE.Vector3(s.pos.x + toHoop.x * 1.15, 0, s.pos.z + toHoop.z * 1.15);
    const dx = target.x - d.pos.x;
    const dz = target.z - d.pos.z;
    const dl = Math.hypot(dx, dz);
    d.input.set(dl > 0.12 ? dx / dl : 0, dl > 0.12 ? dz / dl : 0);
    d.sprint = dl > 2.6;
    if (s.action?.type === 'shoot' && dist2D(d.pos.x, d.pos.z, s.pos.x, s.pos.z) < 2.4) {
      d.setContest(true);
    } else {
      d.setContest(false);
    }
  }

  onShotReleased(shot) {
    const c = this.ch;
    if (c.finished) return;
    c.attempts++;
    c.last = null;
    this.game.ui?.updateChallengeHud?.(this.snapshot());
  }

  onShotScored(shot) {
    const g = this.game;
    const c = this.ch;
    if (c.finished) return;
    shot.gameProcessed = true;
    let valid = true;
    if (this.type === 'three' && shot.points !== 3) valid = false;
    if (this.type === 'dunk' && shot.shotType !== 'dunk') valid = false;
    if (valid) {
      c.makes++;
      c.score += this.type === 'one' ? shot.points : 1;
      c.last = 'make';
      this.shooter.celebrate();
      g.app.court?.net?.(shot.hoopSign);
      g.audio?.swish?.();
      g.audio?.cheer?.(0.55);
      g.app.arena?.triggerLightShow?.();
      g.ui?.toast?.(
        this.type === 'three' ? '三分命中！' : this.type === 'dunk' ? '扣篮成功！' : `+${shot.points} 分`,
        'score'
      );
    } else {
      c.last = 'invalid';
      g.ui?.toast?.(
        this.type === 'three' ? '这不是三分出手' : '需要真正完成扣篮',
        'info'
      );
    }
    if (this.isOne && c.score >= c.target) c.endAfter = true;
    c.awaiting = 0.9;
    g.ball.state = 'dead';
    g.ball.mesh.visible = false;
    g.ball.shadow.visible = false;
    g.ui?.updateChallengeHud?.(this.snapshot());
  }

  onShotLoose(shot) {
    const c = this.ch;
    if (c.finished) return;
    shot.gameProcessed = true;
    c.last = 'miss';
    this.game.audio?.rim?.();
    this.game.ui?.toast?.('未命中', 'info');
    c.awaiting = 0.75;
    this.game.ball.state = 'dead';
    this.game.ball.mesh.visible = false;
    this.game.ball.shadow.visible = false;
    this.game.ui?.updateChallengeHud?.(this.snapshot());
  }

  onBallOut() {
    this.onShotLoose(this.game.ball.shot || { gameProcessed: false });
  }

  onShotBlocked() {
    this.onShotLoose(this.game.ball.shot || { gameProcessed: false });
  }

  finish(reason = 'time') {
    const g = this.game;
    const c = this.ch;
    if (c.finished) return;
    c.finished = true;
    g.state = 'challengeEnd';
    g.ball.state = 'dead';
    g.ball.mesh.visible = false;
    g.ball.shadow.visible = false;
    g.audio?.buzzer?.();
    g.audio?.cheer?.(0.8);
    g.app.arena?.startConfetti?.(5);
    g.app.arena?.triggerLightShow?.();
    g.ui?.hideChallengeHud?.();
    g.ui?.setTouchVisible?.(false);
    g.ui?.showChallengeEnd?.({
      ...this.snapshot(),
      reason,
      label: c.label,
    });
    g.logEvent?.('challengeEnd', { type: this.type, score: c.score, attempts: c.attempts });
  }

  dispose() {
    this.ch.finished = true;
  }
}
