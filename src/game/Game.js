// ---------------------------------------------------------------------------
// CourtStorm game engine: possession, clocks, rules, AI orchestration, shots,
// passes, steals, rebounds, fouls, free throws and quarter flow.
// ---------------------------------------------------------------------------
import * as THREE from 'three';
import {
  COURT,
  TEAMS,
  ROSTERS,
  DIFFICULTY,
  KIT_PRESETS,
  SHOE_TONES,
  isThreePointer,
  isInPaint,
  isOutOfBounds,
} from './constants.js';
import {
  clamp,
  formatClock,
  formatClockTenths,
  makeRng,
  rand,
  chance,
  dist2D,
  TAU,
} from '../utils/math.js';
import { Ball } from '../world/Ball.js';
import { Player } from '../world/Player.js';
import { AI } from '../ai/AI.js';
import { ReplaySystem } from './Replay.js';
import { ChallengeMode } from './ChallengeMode.js';
import { ShotMeter } from '../world/ShotMeter.js';

const BEST_FT = ['PG', 'SG', 'SF'];

export class Game {
  constructor(app, { settings, seed = 123456, attract = false } = {}) {
    this.app = app;
    this.scene = app.scene;
    this.factory = app.factory;
    this.ui = app.ui;
    this.audio = app.audio;
    this.cameraRig = app.cameraRig;
    this.settings = { ...settings };
    this.difficulty = DIFFICULTY[settings.difficulty] || DIFFICULTY.pro;
    this.quarterMinutes = clamp(Number(settings.quarterMinutes) || 4, 1, 12);
    this.seed = seed;
    this.rng = makeRng(seed);
    this.attract = attract;

    this.state = 'attract';
    this.autoplay = false;
    this.paused = false;
    this.timeScale = 1;
    this.gameTime = 0;
    this.quarter = 1;
    this.clock = this.quarterMinutes * 60;
    this.shotClock = 24;
    this.shotClockExpired = false;
    this.shotClockViolated = false;
    this.possession = null;
    this.possessArrow = 'away';
    this.controlled = null;
    this.uiWarning = '';
    this.arenaMessage = 'COURTSTORM ARENA';
    this.eventLog = [];
    this.stats = { shots: 0, made: 0, threeMade: 0, steals: 0, blocks: 0, rebounds: 0, fouls: 0 };

    this.teams = {
      home: this.createTeam('home'),
      away: this.createTeam('away'),
    };
    this.allPlayers = [...this.teams.home.players, ...this.teams.away.players];
    this.applyKitSettings();

    this.ball = new Ball(this.scene, this.factory);
    this.ball.reset(new THREE.Vector3(0, 1.2, 0));
    this.ball.mesh.visible = false;
    this.shotMeter = new ShotMeter(this.scene);

    this.ai = new AI(this);
    this.ai.init();
    this.replay = new ReplaySystem(this);
    this.challengeMode = null;
    this.pendingReplay = null;

    this.charge = { active: false, value: 0, player: null, jumpStarted: false };
    this.paintTimers = new Map();
    this.stealCooldowns = new Map();
    this.jumpCooldowns = new Map();
    this.lastLooseAt = -10;
    this.pickupBlockUntil = 0;
    this.backcourtTimer = 8;
    this.frontcourtEstablished = false;
    this.assistInfo = null;
    this.lastShot = null;
    this.lastShotTeam = null;
    this.lastPass = null;
    this.screenCooldown = 0;
    this.passAlleyOop = false;
    this.alleyOopCooldown = 0;
    this.inboundPassRequired = false;
    this.inbounder = null;
    this.inboundSpot = null;
    this.inboundCountdown = 0;
    this.fastBreak = null;
    this.deadTimer = 0;
    this.inboundTimer = 0;
    this.scoredTimer = 0;
    this.pendingInbound = null;
    this.pendingFreeThrows = null;
    this.pendingQuarterEnd = false;
    this.tipTimer = 0;
    this.tipDone = false;
    this.pendingReplay = null;
    this.inboundPassRequired = false;
    this.inbounder = null;
    this.inboundCountdown = 0;
    this.replay.reset();
    this.ft = null;
    this.lastScoredSign = 1;
    this.lastScoringTeam = null;
    this.arenaMsgTimer = 0;
    this.clockStop = false;

    this.setControlled(this.teams.home.players[0]);
    this.updatePlayerFlags();
  }

  applyKitSettings() {
    if (!this.teams) return;
    const source = this.app?.settings || this.settings;
    const homeIndex = clamp(Number(source.kitHome) || 0, 0, KIT_PRESETS.home.length - 1);
    const awayIndex = clamp(Number(source.kitAway) || 0, 0, KIT_PRESETS.away.length - 1);
    const shoeIndex = clamp(Number(source.shoeTone) || 0, 0, SHOE_TONES.length - 1);
    const shoe = SHOE_TONES[shoeIndex].color;
    for (const p of this.teams.home.players) p.setKit(KIT_PRESETS.home[homeIndex], shoe);
    for (const p of this.teams.away.players) p.setKit(KIT_PRESETS.away[awayIndex], shoe);
  }

  createTeam(id) {
    const meta = TEAMS[id];
    const roster = ROSTERS[id];
    const team = {
      ...meta,
      players: [],
      score: 0,
      fouls: 0,
      rebounds: 0,
      assists: 0,
      steals: 0,
      blocks: 0,
      fgm: 0,
      fga: 0,
      tpm: 0,
      tpa: 0,
      ftm: 0,
      fta: 0,
      turnovers: 0,
    };
    for (let i = 0; i < roster.length; i++) {
      const p = new Player({
        scene: this.scene,
        team,
        data: roster[i],
        index: i,
        factory: this.factory,
        rng: this.rng,
      });
      p.aiSpeedScale = id === 'away' ? this.difficulty.aiSpeed : 1;
      team.players.push(p);
    }
    return team;
  }

  resetStats() {
    for (const team of Object.values(this.teams)) {
      team.score = 0;
      team.fouls = 0;
      team.rebounds = 0;
      team.assists = 0;
      team.steals = 0;
      team.blocks = 0;
      team.fgm = 0;
      team.fga = 0;
      team.tpm = 0;
      team.tpa = 0;
      team.ftm = 0;
      team.fta = 0;
      team.turnovers = 0;
      for (const p of team.players) {
        for (const key of Object.keys(p.stats)) p.stats[key] = 0;
        p.stamina = 1;
        p.action = null;
        p.state = 'idle';
        p.hasBall = false;
        p.paintTime = 0;
        p.charging = false;
      }
    }
    this.stats = { shots: 0, made: 0, threeMade: 0, steals: 0, blocks: 0, rebounds: 0, fouls: 0 };
    this.paintTimers.clear();
    this.stealCooldowns.clear();
    this.eventLog = [];
  }

  // -------------------------------------------------------------------------
  // Attract mode
  // -------------------------------------------------------------------------
  setupAttract() {
    this.state = 'attract';
    this.attract = true;
    this.ball.reset(new THREE.Vector3(6, 1.0, 2));
    const homeSpots = [
      [5.0, 1.5],
      [8.0, 5.4],
      [7.4, -5.6],
      [10.2, 2.4],
      [10.6, -2.0],
    ];
    const awaySpots = [
      [-5.2, -1.4],
      [-8.2, -5.2],
      [-7.6, 5.4],
      [-10.2, -2.2],
      [-10.6, 2.0],
    ];
    this.teams.home.players.forEach((p, i) => {
      p.setPosition(homeSpots[i][0], homeSpots[i][1]);
      p.state = 'idle';
      p.faceToward(-6, 0, true);
      p.charging = false;
      p.hasBall = false;
    });
    this.teams.away.players.forEach((p, i) => {
      p.setPosition(awaySpots[i][0], awaySpots[i][1]);
      p.state = 'idle';
      p.faceToward(6, 0, true);
    });
    const pg = this.teams.home.players[0];
    pg.setPosition(5.0, 1.5);
    pg.faceToward(12.75, 0, true);
    this.ball.giveTo(pg);
    this.ball.state = 'dribble';
    this.setControlled(null);
    this.updatePlayerFlags();
  }

  updateAttract(dt) {
    this.gameTime += dt;
    for (const p of this.allPlayers) {
      p.input.set(0, 0);
      p.sprint = false;
      if (!p.hasBall) p.state = 'idle';
      p.teamHasBall = false;
      p.update(dt, this);
    }
    this.ball.update(dt, this);
    this.arenaMsgTimer += dt;
    if (this.arenaMsgTimer > 5) {
      this.arenaMsgTimer = 0;
      this.arenaMessage = [
        'COURTSTORM ARENA',
        'TIPPING OFF SOON',
        '上海风暴  ·  主场之夜',
        'MAKE SOME NOISE',
      ][Math.floor(this.gameTime / 5) % 4];
    }
  }

  // -------------------------------------------------------------------------
  // Game start / tip-off
  // -------------------------------------------------------------------------
  startChallenge(type) {
    this.challengeMode = new ChallengeMode(this, type);
    this.settings.replays = false;
    this.autoplay = false;
    this.paused = false;
    this.app.attract = false;
    this.app.ui?.hideMenu?.();
    this.app.ui?.hideHUD?.();
    this.app.ui?.hidePause?.();
    this.app.ui?.hideBreak?.();
    this.app.ui?.hideEnd?.();
    this.app.ui?.hideChallengeEnd?.();
    this.app.ui?.showChallengeHud?.(this.challengeMode.snapshot());
    this.challengeMode.start();
    this.app.cameraRig?.setMode?.('third');
    this.app.ui?.setTouchVisible?.(this.app.shouldShowTouch?.() ?? false);
    return this;
  }

  start() {
    this.attract = false;
    this.resetStats();
    this.state = 'tipoff';
    this.quarter = 1;
    this.clock = this.quarterMinutes * 60;
    this.shotClock = 24;
    this.possession = null;
    this.possessArrow = 'away';
    this.tipTimer = 0;
    this.tipDone = false;
    this.pendingReplay = null;
    this.inboundPassRequired = false;
    this.inbounder = null;
    this.inboundCountdown = 0;
    this.replay.reset();
    this.tipWinner = null;
    this.pendingQuarterEnd = false;
    this.pendingInbound = null;
    this.pendingFreeThrows = null;
    this.ft = null;
    this.lastShot = null;
    this.lastShotTeam = null;
    this.assistInfo = null;
    this.fastBreak = null;
    this.backcourtTimer = 8;
    this.frontcourtEstablished = false;
    this.uiWarning = '';
    this.deadTimer = 0;
    this.arenaMessage = 'TIP-OFF';
    this.setupTipPositions();
    this.ball.reset(new THREE.Vector3(0, 1.35, 0));
    this.ball.setTip(new THREE.Vector3(0, 1.35, 0), new THREE.Vector3(0, 6.3, 0));
    this.setControlled(this.teams.home.players[0]);
    this.updatePlayerFlags();
    this.logEvent('start', { quarter: this.quarter });
    this.audio?.whistle();
    this.ui?.toast('跳球！', 'info', `${this.teams.home.name} vs ${this.teams.away.name}`);
    this.announce('比赛开始，双方跳球！');
    this.cameraRig?.setMode(this.settings.camera === 'high' ? 'high' : 'third');
  }

  setupTipPositions() {
    const home = this.teams.home;
    const away = this.teams.away;
    const spotsH = [
      [-5.4, 2.2],
      [-7.0, -5.6],
      [-6.4, 5.6],
      [-1.2, 4.4],
      [1.0, 0.0],
    ];
    const spotsA = [
      [5.4, -2.2],
      [7.0, 5.6],
      [6.4, -5.6],
      [1.2, -4.4],
      [-1.0, 0.0],
    ];
    home.players.forEach((p, i) => {
      p.setPosition(spotsH[i][0], spotsH[i][1]);
      p.faceToward(0, 0, true);
      p.action = null;
      p.state = 'idle';
      p.hasBall = false;
    });
    away.players.forEach((p, i) => {
      p.setPosition(spotsA[i][0], spotsA[i][1]);
      p.faceToward(0, 0, true);
      p.action = null;
      p.state = 'idle';
      p.hasBall = false;
    });
  }

  tipoffUpdate(dt) {
    this.tipTimer += dt;
    this.ball.update(dt, this);
    for (const p of this.allPlayers) {
      p.input.set(0, 0);
      p.update(dt, this);
    }
    if (!this.tipJumped && this.tipTimer > 0.32) {
      this.tipJumped = true;
      this.teams.home.players[4].beginJump('tip', 1.05);
      this.teams.away.players[4].beginJump('tip', 1.05);
    }
    if (!this.tipDone && this.tipTimer > 1.25) {
      this.tipDone = true;
      const homeCenter = this.teams.home.players[4];
      const awayCenter = this.teams.away.players[4];
      const homeScore =
        (homeCenter.attrs.height - 2.08) * 1.5 + homeCenter.attrs.strength * 0.004 + this.rng() * 0.6;
      const awayScore =
        (awayCenter.attrs.height - 2.08) * 1.5 + awayCenter.attrs.strength * 0.004 + this.rng() * 0.6;
      const winner = homeScore >= awayScore ? 'home' : 'away';
      this.tipWinner = winner;
      this.possessArrow = winner === 'home' ? 'away' : 'home';
      const pg = this.teams[winner].players[0];
      pg.setPosition(winner === 'home' ? -6.5 : 6.5, winner === 'home' ? 1.5 : -1.5);
      this.ball.giveTo(pg);
      this.setPossession(winner, { shotClock: 24 });
      this.setControlled(winner === 'home' ? pg : this.nearestHomeDefender(pg));
      this.state = 'live';
      this.clock = this.quarterMinutes * 60;
      this.shotClock = 24;
      this.backcourtTimer = 8;
      this.frontcourtEstablished = false;
      this.ui?.toast(
        `跳球 · ${this.teams[winner].name}球权`,
        'info',
        winner === 'home' ? '主场先攻' : '做好防守'
      );
      this.audio?.cheer(0.35);
      this.logEvent('tipoff', { winner });
      this.arenaMessage = winner === 'home' ? "LET'S GO STORM" : 'DEFENSE';
    }
  }

  // -------------------------------------------------------------------------
  // Main update
  // -------------------------------------------------------------------------
  update(dt) {
    if (this.paused || this.state === 'attract') return;
    dt = clamp(dt * this.timeScale, 0, 0.05);
    this.gameTime += dt;

    if (this.state === 'challenge' && this.challengeMode) {
      this.challengeMode.update(dt);
      this.shotMeter?.update(dt, this.controlled);
      this.updateArenaMood(dt);
      return;
    }
    if (this.state === 'challengeEnd') {
      this.shotMeter?.hide();
      return;
    }
    if (this.state !== 'live') this.shotMeter?.hide();

    if (this.state === 'replay') {
      if (this.app.input.consume('shoot') || this.app.input.consume('pass')) {
        this.skipReplay();
        return;
      }
      this.replay.update(dt);
      return;
    }

    switch (this.state) {
      case 'tipoff':
        this.tipoffUpdate(dt);
        break;
      case 'live':
        this.liveUpdate(dt);
        break;
      case 'scored':
        this.scoredUpdate(dt);
        break;
      case 'dead':
        this.deadUpdate(dt);
        break;
      case 'inbound':
        this.inboundUpdate(dt);
        break;
      case 'freeThrow':
        this.freeThrowUpdate(dt);
        break;
      case 'quarterBreak':
      case 'gameover':
        this.idleUpdate(dt);
        break;
      default:
        break;
    }
    this.updateArenaMood(dt);
  }

  liveUpdate(dt) {
    if (this.inboundPassRequired) {
      this.inboundCountdown = Math.max(0, this.inboundCountdown - dt);
      if (this.inboundCountdown <= 0) {
        const teamId = this.possession;
        const culprit = this.inbounder;
        this.inboundPassRequired = false;
        this.inbounder = null;
        this.turnover(teamId, 'inbound5', { x: this.ball.pos.x, z: this.ball.pos.z }, culprit);
        return;
      }
    }
    // Buzzer-beater drama: if the horn has sounded while a shot is still in
    // the air, play the flight out in slow motion before the replay.
    if (this.clock <= 0 && this.ball.state === 'shot' && this.settings.slowMo) {
      dt *= 0.42;
      if (!this.buzzerSlowAnnounced) {
        this.buzzerSlowAnnounced = true;
        this.ui?.toast('压哨出手！', 'three', '慢动作回放即将开始');
        this.announce('压哨出手！全场屏住呼吸。');
      }
    }
    this.updateUserInput(dt);
    this.ai.update(dt);
    this.updatePlayerStates();
    for (const p of this.allPlayers) p.update(dt, this);
    this.lockInbounder();
    if (this.checkGoaltending()) return;
    if (this.checkChargeFoul()) return;
    if (this.fastBreak) {
      this.fastBreak.timer -= dt;
      if (this.fastBreak.timer <= 0) this.fastBreak = null;
    }
    this.resolveCollisions();
    this.keepAIPlayersInBounds();
    this.keepAIBallHandlerInBounds();
    this.updatePendingActions(dt);
    this.syncHeldBallState();
    this.ball.update(dt, this);
    this.updatePaintTimers(dt);
    this.updateBackcourt(dt);
    this.checkPlayerOutOfBounds();
    this.updateClocks(dt);
    this.updateControlFlags();
    this.updateUIExtras();
    if (this.shotMeter?.visible) this.shotMeter.update(dt, this.controlled);
    this.replay.record(dt);
    this.maybeEndPeriod();
  }

  updatePlayerStates() {
    for (const p of this.allPlayers) {
      p.teamHasBall = this.possession === p.team.id;
      if (p.hasBall) {
        p.setContest(false);
        p.setBoxOut(false);
        p.setChargeStance(false);
      } else if (p !== this.controlled) {
        const paint = isInPaint(p.pos.x, p.pos.z, p.team.id === 'home' ? -1 : 1);
        if (this.ball.state !== 'shot' && this.ball.owner?.action?.type !== 'shoot') {
          p.setContest(false);
        }
        const reboundPhase =
          this.ball.state === 'shot' ||
          (this.ball.state === 'loose' && this.lastShot && !this.lastShot.score);
        p.setBoxOut(
          reboundPhase &&
            !p.jumping &&
            (p.role === 'PF' || p.role === 'C') &&
            paint
        );
      }
      if (p.action) continue;
      if (p.hasBall) p.state = 'dribble';
      else if (this.possession && p.team.id !== this.possession) p.state = 'defense';
      else p.state = 'idle';
    }
  }

  updateControlFlags() {
    for (const p of this.allPlayers) {
      p.controlled = p === this.controlled;
      p.isUser = p === this.controlled;
      p.showTag = p.team.id === 'home' && p !== this.controlled && this.state === 'live';
    }
  }

  keepAIPlayersInBounds() {
    const mx = COURT.halfL - 0.12;
    const mz = COURT.halfW - 0.12;
    for (const p of this.allPlayers) {
      if (p === this.controlled) continue;
      p.pos.x = clamp(p.pos.x, -mx, mx);
      p.pos.z = clamp(p.pos.z, -mz, mz);
    }
  }

  keepAIBallHandlerInBounds() {
    const owner = this.ball.owner;
    if (!owner || owner === this.controlled) return;
    const mx = COURT.halfL - 0.12;
    const mz = COURT.halfW - 0.12;
    if (owner.pos.x > mx) {
      owner.pos.x = mx;
      owner.vel.x = Math.min(0, owner.vel.x);
    } else if (owner.pos.x < -mx) {
      owner.pos.x = -mx;
      owner.vel.x = Math.max(0, owner.vel.x);
    }
    if (owner.pos.z > mz) {
      owner.pos.z = mz;
      owner.vel.z = Math.min(0, owner.vel.z);
    } else if (owner.pos.z < -mz) {
      owner.pos.z = -mz;
      owner.vel.z = Math.max(0, owner.vel.z);
    }
  }

  resolveCollisions() {
    const players = this.allPlayers;
    for (let i = 0; i < players.length; i++) {
      for (let j = i + 1; j < players.length; j++) {
        const a = players[i];
        const b = players[j];
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const d = Math.hypot(dx, dz);
        const minD = 0.68 * Math.max(a.heightScale, b.heightScale);
        if (d < minD) {
          const nx = d > 1e-4 ? dx / d : 1;
          const nz = d > 1e-4 ? dz / d : 0;
          const push = (minD - d) * 0.5;
          a.pos.x -= nx * push;
          a.pos.z -= nz * push;
          b.pos.x += nx * push;
          b.pos.z += nz * push;
          const rel = (b.vel.x - a.vel.x) * nx + (b.vel.z - a.vel.z) * nz;
          if (rel < 0) {
            a.vel.x -= nx * rel * 0.15;
            a.vel.z -= nz * rel * 0.15;
            b.vel.x += nx * rel * 0.15;
            b.vel.z += nz * rel * 0.15;
          }
        }
      }
    }
    const bx = COURT.halfL + 1.9;
    const bz = COURT.halfW + 1.9;
    for (const p of players) {
      p.pos.x = clamp(p.pos.x, -bx, bx);
      p.pos.z = clamp(p.pos.z, -bz, bz);
    }
  }

  updateClocks(dt) {
    if (this.clock > 0) {
      this.clock = Math.max(0, this.clock - dt);
      if (this.clock === 0) {
        if (this.ball.state === 'shot') {
          this.buzzerWaiting = true;
        }
      }
    }
    if (this.shotClock > 0) {
      this.shotClock = Math.max(0, this.shotClock - dt);
      if (this.shotClock === 0) this.handleShotClockExpired();
    }
  }

  handleShotClockExpired() {
    if (this.shotClockExpired || this.shotClockViolated) return;
    if (this.ball.state === 'shot') {
      this.shotClockExpired = true;
      return;
    }
    if (this.state !== 'live') return;
    this.shotClockViolated = true;
    const teamId = this.possession || this.ball.lastTouchTeam || 'home';
    this.turnover(teamId, 'shotclock', { x: this.ball.pos.x, z: this.ball.pos.z }, this.ball.owner);
  }

  updatePaintTimers(dt) {
    const offId = this.possession;
    if (!offId) {
      this.paintTimers.clear();
      return;
    }
    const team = this.teams[offId];
    const attack = team.attack;
    const frontcourt = this.ball.owner && this.ball.owner.pos.x * attack > 0.3;
    let violationPlayer = null;
    for (const p of team.players) {
      const current = this.paintTimers.get(p) || 0;
      const inPaint = frontcourt && isInPaint(p.pos.x, p.pos.z, attack);
      const next = inPaint ? current + dt : Math.max(0, current - dt * 2.4);
      this.paintTimers.set(p, next);
      if (next > 3.0) violationPlayer = p;
    }
    if (violationPlayer) {
      const side = violationPlayer.pos.z >= 0 ? 1 : -1;
      this.turnover(
        offId,
        'threeSeconds',
        {
          x: attack * (COURT.ftX + 0.8),
          z: side * (COURT.halfW - 1.1),
        },
        violationPlayer
      );
      return;
    }
    if (this.controlled && this.paintTimers.get(this.controlled) > 2.05) {
      const t = this.paintTimers.get(this.controlled);
      this.uiWarning = `禁区 3 秒警告 · ${(3 - t).toFixed(1)}s`;
    }
  }

  updateBackcourt(dt) {
    if (!this.possession || !this.ball.owner) return;
    const team = this.teams[this.possession];
    const attack = team.attack;
    const localX = this.ball.owner.pos.x * attack;
    if (!this.frontcourtEstablished) {
      this.backcourtTimer = Math.max(0, this.backcourtTimer - dt);
      if (localX > 0.4) {
        this.frontcourtEstablished = true;
        this.backcourtTimer = 0;
      } else if (this.backcourtTimer <= 0) {
        this.turnover(this.possession, 'eightSeconds', { x: 0, z: 0 }, this.ball.owner);
        return;
      } else if (this.backcourtTimer < 4.2) {
        this.uiWarning = `8 秒推进 · ${this.backcourtTimer.toFixed(1)}s`;
      }
    } else if (localX < -0.9) {
      this.turnover(this.possession, 'backcourt', { x: 0, z: 0 }, this.ball.owner);
    }
  }

  checkPlayerOutOfBounds() {
    const owner = this.ball.owner;
    if (!owner || this.state !== 'live') return;
    if (!isOutOfBounds(owner.pos.x, owner.pos.z, 0.02)) return;
    // Keep the AI honest: it should never gift away a sideline violation due to
    // a dribble animation or a physical nudge. Only the human can step out.
    if (owner !== this.controlled) {
      owner.pos.x = clamp(owner.pos.x, -COURT.halfL + 0.14, COURT.halfL - 0.14);
      owner.pos.z = clamp(owner.pos.z, -COURT.halfW + 0.14, COURT.halfW - 0.14);
      owner.vel.x = 0;
      owner.vel.z = 0;
      return;
    }
    this.turnover(owner.team.id, 'out', {
      x: clamp(owner.pos.x, -COURT.halfL + 0.6, COURT.halfL - 0.6),
      z: clamp(owner.pos.z, -COURT.halfW + 0.6, COURT.halfW - 0.6),
    });
  }

  maybeEndPeriod() {
    if (this.state !== 'live') return;
    if (this.clock > 0) return;
    if (this.ball.state === 'shot') return;
    this.endQuarter();
  }

  // -------------------------------------------------------------------------
  // User control
  // -------------------------------------------------------------------------
  updateUserInput(dt) {
    const c = this.controlled;
    if (!c) return;
    if (this.state !== 'live' && this.state !== 'challenge') return;

    const rawMove = this.app.input.move;
    const move = this.screenToWorldMove(rawMove.x, rawMove.z);
    c.input.set(move.x, move.z);
    c.sprint = this.app.input.sprint && !c.charging;

    // release charge if state changed
    if (this.charge.active && (this.ball.owner !== this.charge.player || this.ball.owner?.team.id !== 'home')) {
      this.cancelCharge();
    }

    const shootPressed = this.app.input.consume('shoot');
    const passPressed = this.app.input.consume('pass');
    const stealPressed = this.app.input.consume('steal');
    const switchPressed = this.app.input.consume('switch');
    const screenPressed = this.app.input.consume('screen');
    const blockPressed = this.app.input.consume('block');
    const blockHeld = this.app.input.isDown('block');
    const skillPressed = this.app.input.consume('skill');

    if (this.charge.active) {
      this.charge.value += dt / 0.72;
      // Quick taps are pump fakes and stay grounded. Once the meter is past
      // the fake threshold, the real shot jump starts; its apex lands on the
      // green window centre.
      if (!this.charge.jumpStarted && this.charge.value >= 0.16) {
        this.charge.jumpStarted = true;
        c.beginChargeJump();
      }
      this.shotMeter.setProgress(this.charge.value);
      this.shotMeter.update(dt, c);
      this.app.ui.setCharge(true, this.charge.value);
      if (this.app.input.wasReleased('shoot')) {
        this.releaseCharge();
      } else if (!this.app.input.isDown('shoot')) {
        this.releaseCharge();
      } else if (this.charge.value >= 1.32) {
        this.releaseCharge(true);
      }
      if (passPressed) {
        this.cancelCharge();
        this.userPass();
      }
      if (stealPressed) this.cancelCharge();
      return;
    }

    const hasBall = this.ball.owner === c;

    if (shootPressed) {
      if (hasBall) {
        this.startCharge();
      } else {
        this.requestJump(c);
      }
    }
    if (passPressed) {
      if (hasBall) this.userPass();
      else if (this.state === 'live') this.switchDefender();
    }
    if (stealPressed) {
      if (hasBall) this.useSkill(c);
      else this.requestSteal(c);
    }
    if (skillPressed) {
      if (hasBall) this.useSkill(c);
      else this.requestCharge(c);
    }
    if (screenPressed) {
      this.callScreen('home', c);
    }
    if (hasBall) {
      c.setContest(false);
      c.setBoxOut(false);
    } else if (this.state === 'live') {
      const reboundPhase =
        this.ball.state === 'shot' ||
        (this.ball.state === 'loose' && this.lastShot && !this.lastShot.score);
      c.setContest(blockHeld);
      c.setBoxOut(blockHeld && reboundPhase);
    }
    if (switchPressed) {
      this.switchDefender();
    }
  }

  startCharge() {
    const c = this.controlled;
    if (!c || this.ball.owner !== c || c.action) return;
    if (this.inboundPassRequired && c === this.inbounder) {
      this.ui?.toast('发球违例', 'foul', '发球后必须先传球，不能直接投篮');
      return;
    }
    if (this.charge.active) return;
    this.charge.active = true;
    this.charge.value = 0;
    this.charge.player = c;
    this.charge.jumpStarted = false;
    c.charging = true;
    this.ball.state = 'held';
    this.shotMeter.show(c);
    this.ui?.setCharge(true, 0);
  }

  cancelCharge() {
    this.shotMeter?.hide();
    if (!this.charge.active) return;
    const p = this.charge.player;
    if (p) {
      p.charging = false;
      p.endChargeJump();
    }
    this.charge.active = false;
    this.charge.value = 0;
    this.charge.player = null;
    this.charge.jumpStarted = false;
    if (p && this.ball.owner === p && this.ball.state === 'held') this.ball.state = 'dribble';
    this.ui?.setCharge(false, 0);
  }

  releaseCharge(auto = false) {
    if (!this.charge.active) return;
    const c = this.charge.player;
    const value = this.charge.value;
    c.charging = false;
    c.endChargeJump();
    this.charge.active = false;
    this.charge.player = null;
    this.charge.jumpStarted = false;
    const center = 0.705;
    let quality = 1 - clamp(Math.abs(value - center) / 0.56, 0, 1);
    quality = 0.16 + quality * 0.84;
    if (value < 0.3) quality *= 0.8;
    if (auto) quality = 0.1;
    this.charge.value = 0;
    this.ui?.setCharge(false, 0);
    // A quick tap is a pump fake, not a horrible shot.
    if (!auto && value < 0.16) {
      this.shotMeter?.hide();
      if (c.beginPumpFake()) {
        this.ball.state = 'held';
        this.ball.owner = c;
        this.audio?.squeak?.(0.6);
        this.ui?.toast('假投', 'info', '点飞防守者后再出手');
        this.logEvent('pumpFake', { player: c.name });
      }
      return;
    }
    const ok = this.requestShot(c, { releaseQuality: quality, instantRelease: true });
    if (ok) {
      this.shotMeter?.flash(quality);
      this.ui?.showShotFeedback(quality);
      if (quality > 0.8) {
        this.audio?.tone({ freq: 1180, type: 'triangle', duration: 0.1, gain: 0.035 });
        this.audio?.tone({ freq: 1760, type: 'sine', duration: 0.12, gain: 0.02, when: 0.05 });
      }
      this.logEvent('release', { player: c.name, quality: +quality.toFixed(2) });
    } else {
      this.shotMeter?.hide();
    }
  }

  useSkill(player) {
    if (this.state !== 'live' || !player || this.ball.owner !== player || player.action) return false;
    const attack = player.team.attack;
    const hoopX = attack * COURT.rimX;
    const dist = Math.hypot(player.pos.x - hoopX, player.pos.z);
    if (dist < 4.6 && (player.speed > 1.6 || player.sprint)) {
      const side = this.rng() < 0.5 ? 1 : -1;
      const ok = this.requestShot(player, {
        kind: 'eurostep',
        releaseQuality: 0.88,
        euroSide: side,
      });
      if (ok) this.logEvent('eurostep', { player: player.name });
      return ok;
    }
    const ok = this.requestShot(player, { kind: 'stepback', releaseQuality: 0.86 });
    if (ok) this.logEvent('stepback', { player: player.name });
    return ok;
  }

  userPass() {
    const c = this.controlled;
    if (!c) return false;
    if (this.ball.owner !== c) return false;
    const dir = this.screenToWorldMove(this.app.input.move.x, this.app.input.move.z);
    const target = this.findBestPassTarget(c, dir);
    if (!target) return false;
    return this.requestPass(c, target);
  }

  get cameraAttackSign() {
    const id = this.possession || this.ball?.lastTouchTeam;
    const team = this.teams[id] || this.teams.home;
    return team.attack;
  }

  screenToWorldMove(mx, mz) {
    if (this.app.cameraRig?.mode === 'third') {
      const s = this.cameraAttackSign;
      return { x: -mz * s, z: mx * s };
    }
    return { x: mx, z: mz };
  }

  userShoot(quality = 0.8) {
    const c = this.controlled;
    if (!c) return false;
    this.cancelCharge();
    return this.requestShot(c, { releaseQuality: quality });
  }

  setControlled(player) {
    if (this.autoplay) {
      this.controlled = null;
      this.updatePlayerFlags();
      return;
    }
    this.controlled = player;
    this.updatePlayerFlags();
  }

  switchDefender() {
    if (!this.controlled) return;
    if (this.possession === 'home') {
      // The user always controls the ball-handler on offense.
      return;
    }
    const ballPos = this.ball.owner?.pos || this.ball.pos;
    const home = this.teams.home.players;
    const sorted = [...home].sort(
      (a, b) =>
        dist2D(a.pos.x, a.pos.z, ballPos.x, ballPos.z) -
        dist2D(b.pos.x, b.pos.z, ballPos.x, ballPos.z)
    );
    const idx = sorted.indexOf(this.controlled);
    const next = sorted[(idx + 1) % sorted.length];
    this.setControlled(next);
    this.logEvent('switch', { player: next.name });
  }

  nearestHomeDefender(target) {
    let best = this.teams.home.players[0];
    let bd = 1e9;
    for (const p of this.teams.home.players) {
      const d = dist2D(p.pos.x, p.pos.z, target.pos?.x ?? target.x, target.pos?.z ?? target.z);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  // -------------------------------------------------------------------------
  // Shooting
  // -------------------------------------------------------------------------
  evaluateShot(player, { releaseQuality = 0.65, kind = 'jumper' } = {}) {
    const attack = player.team.attack;
    const hoopX = attack * COURT.rimX;
    const dist = Math.hypot(player.pos.x - hoopX, player.pos.z);
    const three = isThreePointer(player.pos.x, player.pos.z, attack);
    let def = null;
    let defDist = 99;
    for (const o of this.allPlayers) {
      if (o.team === player.team) continue;
      const d = dist2D(player.pos.x, player.pos.z, o.pos.x, o.pos.z);
      if (d < defDist) {
        defDist = d;
        def = o;
      }
    }
    let base;
    if (kind === 'layup' || kind === 'dunk' || kind === 'eurostep') {
      base =
        0.62 +
        player.attrs.layup * 0.0038 +
        (kind === 'dunk' ? 0.06 : kind === 'eurostep' ? 0.03 : 0);
    } else if (three) {
      base = 0.17 + player.attrs.three * 0.0044;
      base -= Math.max(0, dist - 7.24) * 0.018;
    } else if (dist < 4.8) {
      base = 0.29 + player.attrs.mid * 0.005;
      base -= Math.max(0, dist - 2.4) * 0.015;
    } else {
      base = 0.2 + player.attrs.mid * 0.0048;
      base -= Math.max(0, dist - 4.8) * 0.018;
    }
    let contest = 0;
    if (defDist < 1.35) contest = 0.17;
    else if (defDist < 2.1) contest = 0.09;
    else if (defDist < 3.0) contest = 0.03;
    if (def?.jumpY > 0.18) contest += 0.05;
    if (def?.contest && defDist < 2.8) contest += 0.06;
    base -= contest;
    if (player.speed > 2.4) base -= 0.04;
    base += (releaseQuality - 0.5) * 0.28;
    base -= (1 - player.stamina) * 0.05;
    if (player.team.id === 'away' && !player.controlled) base *= this.difficulty.aiShot;
    const quality = clamp(base, 0.04, 0.97);
    return { quality, dist, three, contest, def, defDist };
  }

  requestShot(player, opts = {}) {
    if (this.state !== 'live' && this.state !== 'challenge') return false;
    if (!player || this.ball.owner !== player || player.action) return false;
    if (this.ball.state !== 'dribble' && this.ball.state !== 'held') return false;
    if (this.inboundPassRequired && player === this.inbounder) {
      this.ui?.toast('发球违例', 'foul', '发球后必须先传球，不能直接投篮');
      return false;
    }
    const attack = player.team.attack;
    const hoopX = attack * COURT.rimX;
    const dist = Math.hypot(player.pos.x - hoopX, player.pos.z);
    const releaseQuality = clamp(opts.releaseQuality ?? 0.6, 0, 1);
    let kind = opts.kind;
    if (!kind) {
      if (dist < 1.45 && (player.role === 'C' || player.role === 'PF') && this.rng() < 0.75) kind = 'dunk';
      else if (dist < 2.75) kind = 'layup';
      else kind = 'jumper';
    }
    if (this.challengeMode?.type === 'dunk' && !opts.kind && dist < 5.2) kind = 'dunk';
    const three =
      (kind === 'jumper' || kind === 'stepback') &&
      isThreePointer(player.pos.x, player.pos.z, attack);
    const points = three ? 3 : 2;
    const evalResult = this.evaluateShot(player, { releaseQuality, kind });
    let makeChance = evalResult.quality;
    if (kind === 'dunk') makeChance = Math.min(0.96, makeChance + 0.1);
    else if (kind === 'eurostep') makeChance = Math.min(0.94, makeChance + 0.055);
    else if (kind === 'stepback') makeChance = Math.max(0.03, makeChance - 0.02);
    if (player.team.id === 'away' && !player.controlled) makeChance *= this.difficulty.aiShot;
    const willMake = this.rng() < makeChance;

    // shot block chance is resolved at release; pre-roll a probability
    let blockable = false;
    for (const o of this.allPlayers) {
      if (o.team === player.team) continue;
      const d = dist2D(player.pos.x, player.pos.z, o.pos.x, o.pos.z);
      if (d < 1.85 && o.jumpY > 0.15) {
        blockable = true;
        break;
      }
    }
    const blockBase =
      kind === 'dunk' ? 0.05 : kind === 'layup' ? 0.15 : kind === 'eurostep' ? 0.12 : kind === 'stepback' ? 0.1 : 0.11;
    const blockChance = blockBase;

    // Shooting fouls. On a make this is an and-one; on a miss it is two/three
    // free throws.
    let foulDefender = null;
    let andOne = false;
    if (evalResult.def && evalResult.defDist < 1.4) {
      if (!willMake && this.rng() < 0.13) foulDefender = evalResult.def;
      else if (willMake && this.rng() < 0.045) {
        andOne = true;
        foulDefender = evalResult.def;
      }
    }
    if (this.challengeMode) {
      blockable = false;
      foulDefender = null;
      andOne = false;
    }
    const contest = evalResult.contest;
    let target;
    if (willMake) {
      target = new THREE.Vector3(hoopX, COURT.rimHeight, 0);
    } else {
      // Misses are deliberately aimed outside the rim opening. Never clamp a
      // miss back toward the centre: that used to create "planned misses" that
      // crossed the rim plane dead centre and were awarded as baskets.
      const side = this.rng() < 0.5 ? -1 : 1;
      // Most misses are aimed at the backboard: the board absorbs the ball
      // and rebounds it back toward the court instead of letting it fly out.
      // The rest are short/side rim misses, never dead-centre.
      const backboardMiss = this.rng() < 0.78;
      // Aim close enough to the iron/board to actually make contact. A miss
      // flying harmlessly past the rim is what used to sail out of bounds.
      // Board misses cross the board face; short misses graze the front iron.
      const tz = side * rand(this.rng, backboardMiss ? 0.08 : 0.05, backboardMiss ? 0.38 : 0.24);
      const tx = backboardMiss
        ? hoopX + attack * rand(this.rng, 0.36, 0.48)
        : hoopX - attack * rand(this.rng, 0.16, 0.28);
      // Board misses are aimed above the rim so the board catches them before
      // the iron can deflect the ball toward the sideline.
      target = new THREE.Vector3(tx, COURT.rimHeight + (backboardMiss ? 0.4 : 0), tz);
    }
    const flightTime =
      kind === 'dunk'
        ? 0.2
        : kind === 'layup'
          ? 0.46
          : kind === 'eurostep'
            ? 0.48
            : 0.58 + Math.min(0.55, dist * 0.045);
    const apexHeight =
      kind === 'dunk'
        ? Math.max(3.55, COURT.rimHeight + 0.45)
        : kind === 'layup' || kind === 'eurostep'
          ? Math.max(3.7, COURT.rimHeight + 0.65)
          : COURT.rimHeight + 1.15 + clamp(dist * 0.028, 0, 0.4);

    player.beginShot(kind, !!opts.instantRelease);
    player.action.faceAngle = Math.atan2(hoopX - player.pos.x, -player.pos.z);
    if (kind === 'eurostep') player.action.euroSide = opts.euroSide ?? (this.rng() < 0.5 ? 1 : -1);
    this.ball.state = 'held';
    this.ball.owner = player;
    player.pendingShot = {
      kind,
      points,
      willMake,
      target,
      flightTime,
      apexHeight,
      releaseQuality,
      makeChance,
      three,
      blockedBy: null,
      blockChance: blockable ? blockChance : 0,
      foulDefender,
      andOne,
      isFreeThrow: false,
    };

    player.stats.fga++;
    if (three) player.stats.tpa++;
    player.team.fga++;
    if (three) player.team.tpa++;
    this.stats.shots++;
    this.lastShotTeam = player.team.id;
    this.paintTimers.clear();
    this.fastBreak = null;
    this.logEvent('shotAttempt', {
      player: player.name,
      kind,
      points,
      quality: +makeChance.toFixed(2),
      release: +releaseQuality.toFixed(2),
      dist: +dist.toFixed(1),
      clock: +this.clock.toFixed(1),
      frontcourt: player.pos.x * attack > 0.3,
    });
    this.cancelCharge();
    return true;
  }

  releaseShot(player) {
    const data = player.pendingShot;
    if (!data) return;
    player.pendingShot = null;
    if (this.ball.owner !== player) return;
    if (this.state !== 'live' && this.state !== 'challenge' && !data.isFreeThrow) return;

    // Deflection at the release point.
    if (data.blockChance > 0) {
      for (const o of this.allPlayers) {
        if (o.team === player.team) continue;
        const d = dist2D(player.pos.x, player.pos.z, o.pos.x, o.pos.z);
        if (d < 1.9 && o.jumpY > 0.2 && this.rng() < data.blockChance) {
          data.blockedBy = o;
          break;
        }
      }
    }

    const handPos = new THREE.Vector3();
    player.getHeldBallPosition(handPos);
    this.ball.pos.copy(handPos);

    if (data.blockedBy) {
      const blocker = data.blockedBy;
      player.hasBall = false;
      this.ball.release();
      const vel = new THREE.Vector3(
        (player.pos.x - blocker.pos.x) * 2.2 + rand(this.rng, -1.2, 1.2),
        rand(this.rng, 1.0, 2.4),
        (player.pos.z - blocker.pos.z) * 2.2 + rand(this.rng, -1.2, 1.2)
      );
      this.ball.setLoose(handPos.clone(), vel, blocker);
      this.ball.state = 'loose';
      this.ball.lastTouch = blocker;
      this.ball.lastTouchTeam = blocker.team.id;
      this.pickupBlockUntil = this.gameTime + 0.16;
      blocker.stats.blocks++;
      blocker.team.blocks++;
      this.stats.blocks++;
      this.possession = null;
      this.audio?.steal();
      this.audio?.cheer(0.45);
      this.cameraRig?.kick(0.35);
      this.ui?.toast('盖帽！', 'steal', `${blocker.name} 送出大帽`);
      this.announce(`${blocker.name} 送出精彩盖帽！`);
      this.logEvent('block', { player: blocker.name, shooter: player.name });
      this.lastShot = { shooter: player, missed: true, team: player.team.id, points: data.points, blocked: true };
      this.lastShotTeam = player.team.id;
      this.updateControlFlags();
      return;
    }

    const attack = player.team.attack;
    player.hasBall = false;
    this.ball.launchShot({
      target: data.target,
      flightTime: data.flightTime,
      apexHeight: data.apexHeight,
      shooter: player,
      points: data.points,
      hoopSign: attack,
      shotType: data.kind,
    });
    this.ball.shot.willMake = data.willMake;
    this.ball.shot.isFreeThrow = data.isFreeThrow;
    this.ball.shot.foul = data.foulDefender ? true : false;
    this.ball.shot.foulDefender = data.foulDefender;
    this.ball.shot.andOne = !!data.andOne;
    this.ball.shot.clockAtRelease = this.clock;
    this.ball.shot.buzzer = this.clock <= 1.6;
    this.ball.shot.assistCandidate = this.assistInfo;
    this.ball.lastTouch = player;
    this.ball.lastTouchTeam = player.team.id;
    this.possession = player.team.id;
    this.challengeMode?.onShotReleased?.(this.ball.shot);
    this.ballPickupBlockUntil = this.gameTime + 0.05;
    this.logEvent('shotReleased', {
      player: player.name,
      kind: data.kind,
      willMake: data.willMake,
      target: [+data.target.x.toFixed(2), +data.target.z.toFixed(2)],
    });
    if (data.kind === 'dunk') {
      this.audio?.cheer(0.5);
      this.cameraRig?.kick(0.3);
    }
  }

  // -------------------------------------------------------------------------
  // Passing
  // -------------------------------------------------------------------------
  findBestPassTarget(player, dir = null) {
    let best = null;
    let bestScore = -1e9;
    const attack = player.team.attack;
    const hoopX = attack * COURT.rimX;
    for (const mate of player.team.players) {
      if (mate === player) continue;
      const dx = mate.pos.x - player.pos.x;
      const dz = mate.pos.z - player.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 1.2) continue;
      // Do not pass back into the backcourt after establishing frontcourt.
      if (this.frontcourtEstablished && mate.pos.x * attack < 0.8) continue;
      let open = 99;
      let laneBlocked = false;
      for (const o of this.allPlayers) {
        if (o.team === player.team) continue;
        const od = dist2D(mate.pos.x, mate.pos.z, o.pos.x, o.pos.z);
        if (od < open) open = od;
        if (this.laneBlocked(player, mate, o, 0.85)) laneBlocked = true;
      }
      if (laneBlocked) open -= 1.2;
      if (open < 0.8) open = 0;
      let score = clamp(open, 0, 4.5) * 1.5;
      score += (mate.pos.x - player.pos.x) * attack * 0.25;
      score -= Math.max(0, d - 11) * 0.9;
      if (dir && Math.hypot(dir.x, dir.z) > 0.15) {
        const len = Math.hypot(dir.x, dir.z);
        const align = (dx / d) * (dir.x / len) + (dz / d) * (dir.z / len);
        score += align * 2.3;
      }
      // shooters get a small bonus if open
      if ((mate.role === 'SG' || mate.role === 'PG') && open > 2.4) score += 0.3;
      if (!laneBlocked && mate.pos.x * attack > player.pos.x * attack) score += 0.45;
      if (score > bestScore) {
        bestScore = score;
        best = mate;
      }
    }
    return best;
  }

  laneBlocked(a, b, defender, radius = 0.9) {
    const ax = a.pos.x;
    const az = a.pos.z;
    const bx = b.pos.x;
    const bz = b.pos.z;
    const abx = bx - ax;
    const abz = bz - az;
    const lenSq = abx * abx + abz * abz;
    if (lenSq < 1e-5) return false;
    const t = clamp(
      ((defender.pos.x - ax) * abx + (defender.pos.z - az) * abz) / lenSq,
      0,
      1
    );
    const px = ax + abx * t;
    const pz = az + abz * t;
    return Math.hypot(defender.pos.x - px, defender.pos.z - pz) < radius;
  }

  requestPass(player, target) {
    if (this.state !== 'live') return false;
    if (this.ball.owner !== player || player.action) return false;
    if (!target) return false;
    this.cancelCharge();
    const angle = Math.atan2(target.pos.x - player.pos.x, target.pos.z - player.pos.z);
    const hoopX = target.team.attack * COURT.rimX;
    const towardRim =
      (hoopX - target.pos.x) * target.vel.x + -target.pos.z * target.vel.z > 0.4;
    const nearRim = dist2D(target.pos.x, target.pos.z, hoopX, 0) < 2.9;
    let targetDefDist = 99;
    for (const o of this.allPlayers) {
      if (o.team === target.team) continue;
      targetDefDist = Math.min(
        targetDefDist,
        dist2D(o.pos.x, o.pos.z, target.pos.x, target.pos.z)
      );
    }
    const alleyOop =
      !target.action &&
      nearRim &&
      targetDefDist > 1.5 &&
      (towardRim || target.speed > 4.6) &&
      this.gameTime > this.alleyOopCooldown &&
      this.rng() < 0.3;
    if (alleyOop) this.alleyOopCooldown = this.gameTime + 12;
    player.beginPass(angle);
    player.pendingPass = { receiver: target, alleyOop };
    this.passAlleyOop = alleyOop;
    this.ball.state = 'held';
    this.ball.owner = player;
    this.lastPass = { passer: player, receiver: target, time: this.gameTime };
    this.logEvent('passAttempt', { from: player.name, to: target.name, alleyOop });
    return true;
  }

  releasePass(player) {
    const data = player.pendingPass;
    if (!data) return;
    player.pendingPass = null;
    if (this.inboundPassRequired && player === this.inbounder) {
      this.inboundPassRequired = false;
      this.inbounder = null;
      this.inboundSpot = null;
      this.inboundCountdown = 0;
    }
    const receiver = data.receiver;
    if (this.ball.owner !== player) return;
    if (this.state !== 'live' && this.state !== 'challenge' && !data.isFreeThrow) return;
    const from = new THREE.Vector3();
    player.getHeldBallPosition(from);
    this.ball.pos.copy(from);
    const target = new THREE.Vector3();
    receiver.getChestPosition(target);
    const dist = from.distanceTo(target);
    player.hasBall = false;
    this.ball.launchPass({
      receiver,
      from,
      target,
      flightTime: clamp(dist / 14 + 0.16, 0.24, 0.8),
      lead: 0.12,
    });
    this.ball.pass.alleyOop = !!data.alleyOop;
    this.ball.lastTouch = player;
    this.ball.lastTouchTeam = player.team.id;
    this.ball.pass.passer = player;
    this.possession = player.team.id;
    this.logEvent('passReleased', { from: player.name, to: receiver.name });
    this.audio?.squeak?.(0.5);
  }

  findInterceptCandidate(ball, fromTeam) {
    let best = null;
    let bd = 0.95;
    for (const p of this.allPlayers) {
      if (p.team.id === fromTeam) continue;
      const d = dist2D(p.pos.x, p.pos.z, ball.pos.x, ball.pos.z);
      if (d < bd && ball.pos.y < 2.5) {
        bd = d;
        best = p;
      }
    }
    if (best && chance(this.rng, 0.022)) return best;
    return null;
  }

  // -------------------------------------------------------------------------
  // Steals / jumps / screens
  // -------------------------------------------------------------------------
  requestSteal(player) {
    if (this.state !== 'live') return false;
    if (player.action || this.ball.owner === player) return false;
    const cd = this.stealCooldowns.get(player) || 0;
    if (this.gameTime < cd) return false;
    const handler = this.ball.owner;
    if (!handler) return false;
    const d = dist2D(player.pos.x, player.pos.z, handler.pos.x, handler.pos.z);
    if (d > 1.7) return false;
    this.stealCooldowns.set(player, this.gameTime + 0.95);
    player.beginSteal(Math.atan2(handler.pos.x - player.pos.x, handler.pos.z - player.pos.z));
    player.pendingSteal = { target: handler };
    return true;
  }

  resolveSteal(player) {
    const data = player.pendingSteal;
    player.pendingSteal = null;
    if (!data || this.state !== 'live') return;
    const handler = this.ball.owner;
    if (!handler || handler !== data.target) return;
    const d = dist2D(player.pos.x, player.pos.z, handler.pos.x, handler.pos.z);
    if (d > 1.55) return;
    let p = 0.16 + (player.attrs.steal - handler.attrs.handle) / 420;
    if (player.controlled) p += 0.05;
    if (player.team.id === 'away') p *= this.difficulty.aiSteal;
    p = clamp(p, 0.05, 0.52);
    if (this.rng() < p) {
      const pos = handler.pos.clone();
      pos.y = 0.9;
      handler.hasBall = false;
      this.ball.release();
      const vel = new THREE.Vector3(
        rand(this.rng, -2.2, 2.2),
        rand(this.rng, 1.2, 2.6),
        rand(this.rng, -2.2, 2.2)
      );
      this.ball.setLoose(pos, vel, player);
      this.ball.lastTouch = player;
      this.ball.lastTouchTeam = player.team.id;
      this.possession = null;
      this.inboundPassRequired = false;
      this.inbounder = null;
      this.lastShot = null;
      this.lastLooseAt = this.gameTime;
      this.pickupBlockUntil = this.gameTime + 0.12;
      player.stats.steals++;
      player.team.steals++;
      this.stats.steals++;
      handler.stats.turnovers++;
      handler.team.turnovers++;
      this.audio?.steal();
      this.audio?.cheer(0.35);
      this.cameraRig?.kick(0.22);
      this.ui?.toast('抢断！', 'steal', `${player.name} 拍掉了球`);
      this.announce(`${player.name} 完成抢断，快攻机会！`);
      this.app.arena?.setExcitement(0.7);
      this.logEvent('steal', { player: player.name, victim: handler.name });
      this.updateControlFlags();
    } else if (this.rng() < 0.12) {
      this.callFoul(player.team.id, player, 'reach');
    }
  }

  requestJump(player) {
    if (player.jumping) return false;
    player.setContest(false);
    player.setBoxOut(false);
    player.setChargeStance(false);
    player.beginJump('block', 1.0);
    this.logEvent('jump', { player: player.name });
    return true;
  }

  requestCharge(player) {
    if (this.state !== 'live' || !player || player.hasBall) return false;
    if (player.jumping || player.chargeStance) return false;
    player.setChargeStance(true);
    this.ui?.toast('造进攻犯规', 'info', `${player.name} 站稳防守位置`);
    this.logEvent('chargeStance', { player: player.name });
    return true;
  }

  checkGoaltending() {
    const ball = this.ball;
    if (this.state !== 'live' || ball.state !== 'shot' || !ball.shot || ball.shot.scored) return false;
    if (ball.vel.y >= 0) return false;
    if (ball.pos.y < COURT.rimHeight - 0.15 || ball.pos.y > COURT.rimHeight + 0.9) return false;
    const sign = ball.shot.hoopSign ?? (ball.pos.x >= 0 ? 1 : -1);
    const rimX = sign * COURT.rimX;
    if (Math.hypot(ball.pos.x - rimX, ball.pos.z) > 1.25) return false;
    for (const p of this.allPlayers) {
      if (p.team.id === ball.shot.shooter.team.id) continue;
      if (p.jumpY < 0.45) continue;
      const dx = p.pos.x - ball.pos.x;
      const dz = p.pos.z - ball.pos.z;
      const reach = 2.25 + p.jumpY * 0.8;
      if (Math.hypot(dx, dz) < 0.82 && ball.pos.y < reach) {
        ball.shot.scored = true;
        ball.shot.goaltending = true;
        this.ui?.toast('干扰球！', 'dunk', `${p.name} 在篮筐上方触碰球`);
        this.announce(`干扰球！${ball.shot.shooter.name} 获得进球。`);
        this.logEvent('goaltending', { player: p.name, shooter: ball.shot.shooter.name });
        this.onShotScored(ball, ball.shot);
        return true;
      }
    }
    return false;
  }

  checkChargeFoul() {
    const handler = this.ball.owner;
    if (!handler || this.state !== 'live' || handler.speed < 2.3) return false;
    const attack = handler.team.attack;
    if (handler.pos.x * attack < 0.6) return false;
    for (const defender of this.allPlayers) {
      if (defender.team === handler.team || !defender.chargeStance || defender.jumping) continue;
      if (defender.speed > 1.35) continue;
      const d = dist2D(defender.pos.x, defender.pos.z, handler.pos.x, handler.pos.z);
      if (d < 0.82) {
        this.callOffensiveFoul(handler, defender);
        return true;
      }
    }
    return false;
  }

  callOffensiveFoul(handler, defender) {
    if (this.state !== 'live') return;
    defender.setChargeStance(false);
    handler.stats.fouls++;
    handler.team.fouls++;
    this.stats.fouls++;
    handler.action = null;
    handler.hasBall = false;
    const spot = { x: handler.pos.x, z: handler.pos.z };
    this.turnover(handler.team.id, 'charge', spot, handler);
    this.audio?.whistle();
    this.ui?.toast('进攻犯规！', 'foul', `${handler.name} 带球撞人 · ${defender.name} 造犯规`);
    this.announce(`${defender.name} 站稳了！${handler.name} 进攻犯规。`);
    this.logEvent('offensiveFoul', { player: handler.name, defender: defender.name });
  }

  callScreen(teamId, handler) {
    if (this.state !== 'live') return false;
    if (!handler || this.ball.owner !== handler) return false;
    if (this.screenCooldown > this.gameTime) return false;
    const id = typeof teamId === 'string' ? teamId : teamId?.id;
    const team = this.teams[id];
    if (!team) return false;
    let screener = null;
    for (const p of team.players) {
      if (p === handler) continue;
      if (p.role === 'PF' || p.role === 'C') {
        screener = p;
        break;
      }
    }
    if (!screener) screener = team.players.find((p) => p !== handler);
    if (!screener) return false;
    screener.ai.screen = 1.8;
    screener.ai.screenFor = handler;
    this.screenCooldown = this.gameTime + 2.5;
    this.ui?.toast('挡拆！', 'info', `${screener.name} 上前掩护`);
    this.logEvent('screen', { screener: screener.name, handler: handler.name });
    return true;
  }

  // -------------------------------------------------------------------------
  // Pending action releases
  // -------------------------------------------------------------------------
  syncHeldBallState() {
    const owner = this.ball.owner;
    if (!owner) return;
    if (owner.action?.type === 'pumpfake' || owner.charging) {
      this.ball.state = 'held';
    } else if (!owner.action && this.ball.state === 'held') {
      this.ball.state = 'dribble';
    }
  }

  updatePendingActions(dt) {
    for (const p of this.allPlayers) {
      const a = p.action;
      if (!a) {
        p.pendingShot = null;
        p.pendingPass = null;
        p.pendingSteal = null;
        continue;
      }
      if (!a.released && a.t >= a.release) {
        a.released = true;
        if (a.type === 'shoot' && p.pendingShot) this.releaseShot(p);
        else if (a.type === 'pass' && p.pendingPass) this.releasePass(p);
        else if (a.type === 'steal' && p.pendingSteal) this.resolveSteal(p);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Pickups and loose ball
  // -------------------------------------------------------------------------
  tryPickupBall(ball) {
    if (this.state !== 'live') return;
    if (ball.state !== 'loose' && ball.state !== 'tip') return;
    if (this.gameTime < this.pickupBlockUntil) return;
    if (this.gameTime - this.lastLooseAt < 0.1) return;
    let best = null;
    let bd = 1e9;
    for (const p of this.allPlayers) {
      const d = dist2D(p.pos.x, p.pos.z, ball.pos.x, ball.pos.z);
      const boxBonus = p.boxOut ? 0.24 : 0;
      const reach = 2.05 + p.jumpY * 0.85 + (p.boxOut ? 0.12 : 0);
      if (d < 0.82 + boxBonus && ball.pos.y < reach && ball.pos.y > 0.02) {
        const priority = d - boxBonus;
        if (priority < bd) {
          bd = priority;
          best = p;
        }
      }
    }
    if (!best) return;

    const wasShot = this.lastShot;
    const rebound = wasShot && !wasShot.score;
    const pos = ball.pos.clone();
    best.hasBall = true;
    ball.giveTo(best);
    ball.state = 'dribble';
    ball.vel.set(0, 0, 0);
    this.ball.state = 'dribble';
    best.state = 'dribble';
    this.possession = best.team.id;
    this.frontcourtEstablished = best.pos.x * best.team.attack > 0.3;
    this.backcourtTimer = this.frontcourtEstablished ? 0 : 8;
    this.paintTimers.clear();
    this.assistInfo = null;
    this.lastPass = null;
    this.passAlleyOop = false;

    let newShotClock = 24;
    if (wasShot) {
      const offRebound = wasShot.team === best.team.id;
      newShotClock = offRebound ? 14 : 24;
      best.stats.rebounds++;
      best.team.rebounds++;
      this.stats.rebounds++;
      if (offRebound) {
        this.ui?.toast('前场篮板', 'info', `${best.name} 二次进攻`);
        this.audio?.cheer(0.3);
      }
      this.logEvent('rebound', { player: best.name, offensive: offRebound });
    } else {
      this.logEvent('looseBall', { player: best.name });
    }
    this.shotClock = newShotClock;
    this.shotClockExpired = false;
    this.shotClockViolated = false;
    this.lastShot = null;
    this.lastShotTeam = null;
    this.setPossession(best.team.id, { shotClock: newShotClock });
    if (wasShot && best.team.id !== wasShot.team) {
      this.fastBreak = { teamId: best.team.id, timer: 3.8 };
      this.ui?.toast('快攻！', 'info', `${best.name} 发动转换`);
      this.logEvent('fastBreak', { team: best.team.id, player: best.name });
    } else if (wasShot) {
      this.fastBreak = null;
    }
    if (best.team.id === 'home') this.setControlled(best);
    else this.setControlled(this.nearestHomeDefender(best));
    this.audio?.catchBall();
    this.updatePlayerFlags();
    if (this.clock <= 0) this.pendingQuarterEnd = true;
    return { player: best, pos };
  }

  // -------------------------------------------------------------------------
  // Ball callbacks
  // -------------------------------------------------------------------------
  onShotScored(ball, shot) {
    if (this.state === 'challenge' && this.challengeMode) {
      this.challengeMode.onShotScored(shot);
      return;
    }
    if (shot.gameProcessed) return;
    shot.gameProcessed = true;
    if (this.state === 'freeThrow') {
      this.freeThrowMade(ball, shot);
      return;
    }
    const shooter = shot.shooter;
    const team = shooter.team;
    const points = shot.points;
    team.score += points;
    shooter.stats.points += points;
    this.applyPlusMinus(team.id, points);
    shooter.stats.fgm++;
    team.fgm++;
    if (points === 3) {
      shooter.stats.tpm++;
      team.tpm++;
      this.stats.threeMade++;
    }
    this.stats.made++;
    let assistedBy = null;
    const assist = shot.assistCandidate || this.assistInfo;
    if (
      assist &&
      assist.receiver === shooter &&
      assist.passer &&
      assist.passer !== shooter &&
      assist.passer.team.id === team.id &&
      this.gameTime - assist.time < 5.2
    ) {
      assist.passer.stats.assists++;
      assist.passer.team.assists++;
      assistedBy = assist.passer;
    }
    this.lastScoringTeam = team.id;
    this.lastScoredSign = shot.hoopSign;
    this.audio?.swish();
    this.audio?.cheer(points === 3 ? 0.95 : 0.65);
    this.cameraRig?.kick(points === 3 ? 0.55 : 0.35);
    this.app.court?.net(shot.hoopSign);
    this.app.arena?.setExcitement(1.0);
    this.app.arena?.triggerLightShow?.();
    this.announce(
      `${shooter.name} ${shot.shotType === 'dunk' ? '暴扣得分' : points === 3 ? '三分命中' : '投篮命中'}！${
        assistedBy ? `助攻来自 ${assistedBy.name}。` : ''
      }`
    );
    const sub = assistedBy ? `${shooter.name} · 助攻 ${assistedBy.name}` : shooter.name;
    if (shot.shotType === 'dunk') {
      this.ui?.toast('暴扣！+2', 'dunk', sub);
    } else if (points === 3) {
      this.ui?.toast('三分命中！+3', 'three', sub);
    } else {
      this.ui?.toast('投篮命中 +2', 'score', sub);
    }
    shooter.celebrate();
    this.possession = team.id;
    this.fastBreak = null;
    this.state = 'scored';
    this.deadTimer = 1.9;
    this.pendingQuarterEnd = this.clock <= 0;
    if (shot.andOne) {
      this.pendingAndOne = { teamId: team.id, shooter };
      this.ui?.toast('2+1！加罚一次', 'dunk', shooter.name);
    }
    this.cancelCharge();
    this.logEvent('score', {
      team: team.id,
      points,
      shooter: shooter.name,
      assist: assistedBy?.name ?? null,
      ballY: +this.ball.pos.y.toFixed(2),
      rimY: COURT.rimHeight,
      goaltending: !!shot.goaltending,
      ballHoriz: shot.scoredHoriz != null ? +shot.scoredHoriz.toFixed(2) : null,
    });
    // High-light replay: dunks, threes, and buzzer beaters.
    const buzzer = !!(shot.buzzer || this.clock <= 1.2 || shot.clockAtRelease <= 0.2);
    const wantsReplay =
      this.settings.replays !== false &&
      (buzzer || points === 3 || shot.shotType === 'dunk' || shot.andOne || (this.quarter >= 4 && this.clock < 120));
    if (wantsReplay) {
      const clip = this.replay.capture({
        label: buzzer ? '压哨镜头' : shot.shotType === 'dunk' ? '暴扣回放' : points === 3 ? '三分回放' : '精彩回放',
        buzzer,
        highlight: true,
        sign: shot.hoopSign,
        speed: buzzer ? 0.55 : 0.9,
      });
      this.pendingReplay = { clip, delay: 0.75, buzzer };
      this.logEvent('replayQueued', { label: clip.label, buzzer });
    }
    this.uiWarning = '';
  }

  onShotLoose(ball, shot) {
    if (this.state === 'challenge' && this.challengeMode) {
      this.challengeMode.onShotLoose(shot);
      return;
    }
    if (shot.gameProcessed && !shot.scored) {
      // Already handled as a foul/block etc.
    }
    if (this.state === 'freeThrow') {
      this.freeThrowMissed(ball, shot);
      return;
    }
    if (shot.gameProcessed) return;
    shot.gameProcessed = true;
    if (shot.foul && shot.foulDefender && !shot.foulHandled) {
      shot.foulHandled = true;
      this.pendingFreeThrows = {
        teamId: shot.shooter.team.id,
        count: shot.points === 3 ? 3 : 2,
        shooter: shot.shooter,
        reason: 'shooting',
      };
      this.ball.state = 'dead';
      this.ball.mesh.visible = false;
      this.ball.shadow.visible = false;
      this.state = 'dead';
      this.deadTimer = 1.2;
      this.cancelCharge();
      this.audio?.whistle();
      this.ui?.toast('投篮犯规！', 'foul', `${shot.foulDefender.name} 犯规 · ${shot.points === 3 ? '三' : '两'}罚`);
      this.announce(`${shot.foulDefender.name} 投篮犯规，${shot.shooter.name} 获得罚球。`);
      this.logEvent('shootingFoul', {
        player: shot.foulDefender.name,
        shooter: shot.shooter.name,
      });
      this.uiWarning = '';
      return;
    }
    if (this.shotClockExpired) {
      this.turnover(
        shot.shooter.team.id,
        'shotclock',
        { x: this.ball.pos.x, z: this.ball.pos.z },
        shot.shooter
      );
      return;
    }
    this.lastShot = {
      shooter: shot.shooter,
      team: shot.shooter.team.id,
      points: shot.points,
      missed: true,
    };
    this.lastShotTeam = shot.shooter.team.id;
    this.lastLooseAt = this.gameTime;
    this.pickupBlockUntil = this.gameTime + 0.12;
    this.shotClock = Math.max(this.shotClock, 14);
    this.logEvent('miss', {
      shooter: shot.shooter.name,
      target: [+shot.target.x.toFixed(2), +shot.target.z.toFixed(2)],
      at: [+this.ball.pos.x.toFixed(2), +this.ball.pos.y.toFixed(2), +this.ball.pos.z.toFixed(2)],
      rimHit: !!shot.rimHit,
      boardHit: !!shot.boardHit,
    });
    if (this.rng() < 0.35) this.audio?.ooh();
    if (this.clock <= 0) this.pendingQuarterEnd = true;
  }

  onRimHit(ball) {
    this.audio?.rim();
    this.cameraRig?.kick(0.08);
    if (this.shotClockExpired) this.shotClockExpired = false;
    if (this.rng() < 0.25) this.audio?.ooh();
  }

  onBoardHit(ball) {
    this.audio?.board();
    this.cameraRig?.kick(0.06);
  }

  onBallBounce(ball, strength) {
    this.audio?.bounce(Math.min(1, strength));
    if (strength > 0.7) this.audio?.squeak?.(0.3);
  }

  onBallOut(ball, pos) {
    if (this.state === 'challenge' && this.challengeMode) {
      this.challengeMode.onBallOut();
      return;
    }
    if (this.state !== 'live') return;
    const lastTeam = ball.lastTouchTeam || this.possession || 'home';
    this.turnover(
      lastTeam,
      'out',
      {
        x: clamp(pos.x, -COURT.halfL + 0.6, COURT.halfL - 0.6),
        z: clamp(pos.z, -COURT.halfW + 0.6, COURT.halfW - 0.6),
      },
      ball.lastTouch
    );
  }

  onPassComplete(ball, receiver, passInfo) {
    if (this.state !== 'live') return;
    receiver.hasBall = true;
    receiver.state = 'dribble';
    this.ball.state = 'dribble';
    this.possession = receiver.team.id;
    this.paintTimers.clear();
    const passer = this.lastPass?.passer;
    if (passer && passer !== receiver) {
      this.assistInfo = { passer, receiver, time: this.gameTime };
    }
    if (receiver.team.id === 'home') {
      this.setControlled(receiver);
    } else {
      this.setControlled(this.nearestHomeDefender(receiver));
    }
    const alleyOop = !!this.passAlleyOop;
    this.passAlleyOop = false;
    this.audio?.catchBall();
    this.logEvent('catch', { player: receiver.name, alleyOop });
    if (alleyOop && !receiver.action) {
      this.ui?.toast('空中接力！', 'dunk', `${passer?.name ?? ''} → ${receiver.name}`);
      this.audio?.cheer(0.65);
      this.cameraRig?.kick(0.22);
      this.logEvent('alleyOop', { player: receiver.name, passer: passer?.name });
      this.requestShot(receiver, {
        kind: 'dunk',
        releaseQuality: 0.95,
        alleyOop: true,
      });
    }
    this.updatePlayerFlags();
  }

  onPassIntercepted(ball, interceptor, intended) {
    if (this.state !== 'live') return;
    const passer = this.lastPass?.passer;
    if (passer) {
      passer.stats.turnovers++;
      passer.team.turnovers++;
    }
    this.ball.release();
    this.ball.giveTo(interceptor);
    this.ball.state = 'dribble';
    interceptor.hasBall = true;
    interceptor.state = 'dribble';
    this.possession = interceptor.team.id;
    this.shotClock = 24;
    this.shotClockExpired = false;
    this.shotClockViolated = false;
    this.backcourtTimer = 8;
    this.frontcourtEstablished = interceptor.pos.x * interceptor.team.attack > 0.3;
    this.assistInfo = null;
    this.lastPass = null;
    this.lastShot = null;
    this.passAlleyOop = false;
    this.inboundPassRequired = false;
    this.inbounder = null;
    interceptor.stats.steals++;
    interceptor.team.steals++;
    this.stats.steals++;
    if (interceptor.team.id === 'home') this.setControlled(interceptor);
    else this.setControlled(this.nearestHomeDefender(interceptor));
    this.audio?.steal();
    this.audio?.cheer(0.35);
    this.cameraRig?.kick(0.2);
    this.ui?.toast('传球被断！', 'steal', `${interceptor.name} 拦截成功`);
    this.logEvent('interception', { player: interceptor.name, intended: intended?.name });
    this.updatePlayerFlags();
  }

  onPassLoose(ball) {
    if (this.state !== 'live') return;
    this.possession = null;
    this.passAlleyOop = false;
    this.lastPass = null;
    this.lastLooseAt = this.gameTime;
    this.pickupBlockUntil = this.gameTime + 0.15;
    this.logEvent('passLoose', {});
  }

  // -------------------------------------------------------------------------
  // Possession / dead ball / inbound
  // -------------------------------------------------------------------------
  setPossession(teamId, { shotClock = 24 } = {}) {
    this.inboundPassRequired = false;
    this.inbounder = null;
    this.inboundCountdown = 0;
    const prev = this.possession;
    if (prev !== teamId) {
      this.ai?.resetAll?.();
      this.passAlleyOop = false;
    }
    this.possession = teamId;
    this.shotClock = shotClock;
    this.shotClockExpired = false;
    this.shotClockViolated = false;
    this.paintTimers.clear();
    if (prev !== teamId) this.assistInfo = null;
    const team = this.teams[teamId];
    const owner = this.ball.owner;
    if (owner) {
      const localX = owner.pos.x * team.attack;
      this.frontcourtEstablished = localX > 0.3;
      this.backcourtTimer = this.frontcourtEstablished ? 0 : 8;
    } else {
      this.frontcourtEstablished = false;
      this.backcourtTimer = 8;
    }
    this.ai.lastPossession = null;
    this.ai.assignmentTimer = 0;
    if (teamId === 'home' && owner) this.setControlled(owner);
    else if (teamId === 'away') {
      this.setControlled(this.nearestHomeDefender(owner || { x: 0, z: 0 }));
    }
  }

  lockInbounder() {
    if (!this.inboundPassRequired || !this.inbounder) return;
    const p = this.inbounder;
    if (this.inboundSpot) p.setPosition(this.inboundSpot.x, this.inboundSpot.z);
    p.input.set(0, 0);
    p.vel.set(0, 0, 0);
  }

  startInbound(teamId, spot, reason = 'out') {
    if (this.state === 'gameover') return;
    if (this.clock <= 0) {
      this.endQuarter();
      return;
    }
    const team = this.teams[teamId];
    this.state = 'inbound';
    this.inboundTimer = 1.5;
    this.inboundReason = reason;
    this.pendingInbound = null;
    this.pendingFreeThrows = null;
    this.lastShot = null;
    this.lastShotTeam = null;
    this.passAlleyOop = false;
    this.fastBreak = null;
    this.buzzerSlowAnnounced = false;
    this.cancelCharge();
    this.ball.reset(new THREE.Vector3(spot.x, 1.2, spot.z));
    this.layoutInbound(team, spot);
    this.ai?.resetAll?.();
    const pg = team.players[0];
    this.ball.giveTo(pg);
    this.ball.state = 'dribble';
    this.setPossession(teamId, { shotClock: 24 });
    // FIBA/NBA inbounds must be passed in; the inbounder may not turn and
    // shoot before the ball is released.
    this.inboundPassRequired = true;
    this.inbounder = pg;
    this.inboundSpot = { x: pg.pos.x, z: pg.pos.z };
    this.inboundCountdown = 5;
    this.setControlled(teamId === 'home' ? pg : this.nearestHomeDefender(pg));
    this.audio?.whistle();
    const reasonText =
      reason === 'made'
        ? '底线发球'
        : reason === 'foul'
          ? '犯规 · 边线发球'
          : reason === 'quarter'
            ? '新一节开始'
            : '边线发球';
    this.ui?.toast(reasonText, 'info', this.teams[teamId].name);
    this.logEvent('inbound', { team: teamId, reason });
    this.updatePlayerFlags();
    this.uiWarning = '';
  }

  layoutInbound(team, spot) {
    const attack = team.attack;
    const opponent = this.teams[team.id === 'home' ? 'away' : 'home'];
    const sx = clamp(spot.x, -COURT.halfL + 0.5, COURT.halfL - 0.5);
    const sz = clamp(spot.z, -COURT.halfW + 0.5, COURT.halfW - 0.5);
    const offsets = [
      [0, 0],
      [4.8, 6.0],
      [5.8, -6.0],
      [8.2, 2.7],
      [7.6, -2.6],
    ];
    team.players.forEach((p, i) => {
      const off = offsets[i] || [6, 0];
      const x = clamp(sx + attack * off[0], -COURT.halfL + 0.5, COURT.halfL - 0.5);
      const z = clamp(sz + off[1], -COURT.halfW + 0.5, COURT.halfW - 0.5);
      p.setPosition(x, z);
      p.faceToward(attack * COURT.rimX, 0, true);
      p.action = null;
      p.state = 'idle';
      p.hasBall = false;
    });
    const ownHoopX = -attack * COURT.rimX;
    opponent.players.forEach((p, i) => {
      const man = team.players[i] || team.players[0];
      const dx = ownHoopX - man.pos.x;
      const dz = -man.pos.z;
      const len = Math.hypot(dx, dz) || 1;
      const x = clamp(man.pos.x + (dx / len) * 2.3, -COURT.halfL + 0.5, COURT.halfL - 0.5);
      const z = clamp(man.pos.z + (dz / len) * 2.3, -COURT.halfW + 0.5, COURT.halfW - 0.5);
      p.setPosition(x, z);
      p.faceToward(man.pos.x, man.pos.z, true);
      p.action = null;
      p.state = 'defense';
      p.hasBall = false;
    });
    const inbounder = team.players[0];
    inbounder.setPosition(sx, sz);
    inbounder.faceToward(attack * COURT.rimX, 0, true);
    this.ball.reset(new THREE.Vector3(sx, 1.2, sz));
  }

  inboundUpdate(dt) {
    this.inboundTimer -= dt;
    if (this.inboundPassRequired) {
      this.inboundCountdown = Math.max(0, this.inboundCountdown - dt);
    }
    for (const p of this.allPlayers) {
      p.input.set(0, 0);
      p.sprint = false;
      p.update(dt, this);
    }
    this.lockInbounder();
    this.ball.update(dt, this);
    if (this.inboundTimer <= 0) {
      this.state = 'live';
      this.inboundTimer = 0;
      const team = this.teams[this.possession];
      this.shotClock = 24;
      this.shotClockExpired = false;
      this.shotClockViolated = false;
      this.backcourtTimer = 8;
      this.frontcourtEstablished = false;
      this.clock = Math.max(0.2, this.clock);
      this.logEvent('live', { team: this.possession });
      this.updatePlayerFlags();
    }
  }

  turnover(teamId, reason, spot, culprit = null) {
    if (this.state !== 'live' && this.state !== 'freeThrow') return;
    if (this.state === 'freeThrow') return;
    let player = culprit;
    if (!player) {
      if (this.ball.owner && this.ball.owner.team.id === teamId) player = this.ball.owner;
      else if (this.ball.lastTouch && this.ball.lastTouch.team?.id === teamId) player = this.ball.lastTouch;
    }
    if (player) player.stats.turnovers++;
    this.state = 'dead';
    this.deadTimer = 1.1;
    this.fastBreak = null;
    this.cancelCharge();
    const other = teamId === 'home' ? 'away' : 'home';
    const s = spot || this.ball.pos;
    this.pendingInbound = {
      teamId: other,
      spot: {
        x: clamp(s.x, -COURT.halfL + 0.6, COURT.halfL - 0.6),
        z: clamp(s.z, -COURT.halfW + 0.6, COURT.halfW - 0.6),
      },
      reason,
    };
    this.ball.state = 'dead';
    this.ball.mesh.visible = false;
    this.ball.shadow.visible = false;
    this.teams[teamId].turnovers++;
    this.audio?.whistle();
    const reasonText =
      reason === 'shotclock'
        ? '24 秒违例'
        : reason === 'threeSeconds'
          ? '禁区 3 秒违例'
          : reason === 'eightSeconds'
            ? '8 秒未过半场'
            : reason === 'backcourt'
              ? '回场违例'
              : reason === 'out'
                ? '球出界'
                : reason === 'inbound5'
                  ? '5 秒发球违例'
                  : reason === 'charge'
                    ? '带球撞人'
                    : '失误';
    this.ui?.toast(reasonText, 'foul', `${this.teams[teamId].name} 球权转换`);
    this.logEvent('turnover', { team: teamId, reason });
    this.uiWarning = '';
    this.updatePlayerFlags();
  }

  deadUpdate(dt) {
    this.deadTimer -= dt;
    for (const p of this.allPlayers) {
      p.input.set(0, 0);
      p.update(dt, this);
    }
    this.ball.update(dt, this);
    if (this.deadTimer > 0) return;
    if (this.clock <= 0) {
      this.endQuarter();
      return;
    }
    if (this.pendingFreeThrows) {
      const ft = this.pendingFreeThrows;
      this.pendingFreeThrows = null;
      this.startFreeThrows(ft.teamId, ft.count, ft.shooter);
      return;
    }
    if (this.pendingInbound) {
      const info = this.pendingInbound;
      this.pendingInbound = null;
      this.startInbound(info.teamId, info.spot, info.reason);
      return;
    }
    if (this.pendingQuarterEnd) {
      this.endQuarter();
      return;
    }
    this.startInbound(this.possession === 'home' ? 'away' : 'home', { x: 0, z: 0 }, 'out');
  }

  scoredUpdate(dt) {
    if (this.pendingReplay) {
      for (const p of this.allPlayers) {
        p.input.set(0, 0);
        p.update(dt, this);
      }
      this.ball.update(dt, this);
      this.pendingReplay.delay -= dt;
      if (this.pendingReplay.delay <= 0) {
        const clip = this.pendingReplay.clip;
        this.pendingReplay = null;
        this.startReplay(clip);
      }
      return;
    }
    this.deadTimer -= dt;
    for (const p of this.allPlayers) {
      p.input.set(0, 0);
      p.update(dt, this);
    }
    this.ball.update(dt, this);
    if (this.deadTimer > 0) return;
    this.finishScoredPlay();
  }

  startReplay(clip) {
    if (!clip) {
      this.finishScoredPlay();
      return false;
    }
    this.arenaMessage = 'REPLAY';
    const ok = this.replay.start(clip, () => {
      this.state = 'scored';
      this.finishScoredPlay();
    });
    if (!ok) this.finishScoredPlay();
    return ok;
  }

  skipReplay() {
    if (this.state !== 'replay') return;
    this.replay.skip();
  }

  playHighlight(index = 0) {
    if (this.state !== 'gameover') return false;
    const clip = this.replay.highlights[index] || this.replay.highlights[0];
    if (!clip) return false;
    this.app.ui?.hideEnd();
    this.replay.start(clip, () => {
      this.state = 'gameover';
      this.app.ui?.showEnd(this.getSummary());
      this.app.ui?.setTouchVisible(false);
    });
    return true;
  }

  finishScoredPlay() {
    if (this.pendingQuarterEnd || this.clock <= 0) {
      this.endQuarter();
      return;
    }
    if (this.pendingAndOne) {
      const info = this.pendingAndOne;
      this.pendingAndOne = null;
      this.startFreeThrows(info.teamId, 1, info.shooter);
      return;
    }
    const conceding = this.lastScoringTeam === 'home' ? 'away' : 'home';
    this.startInbound(
      conceding,
      { x: this.lastScoredSign * (COURT.halfL - 0.75), z: 0 },
      'made'
    );
    this.arenaMessage = 'BUCKET!';
  }

  idleUpdate(dt) {
    for (const p of this.allPlayers) {
      p.input.set(0, 0);
      p.sprint = false;
      p.update(dt, this);
    }
  }

  // -------------------------------------------------------------------------
  // Free throws
  // -------------------------------------------------------------------------
  startFreeThrows(teamId, count, shooter) {
    if (this.state === 'gameover') return;
    const team = this.teams[teamId];
    if (!shooter || shooter.team !== team) {
      shooter = team.players.find((p) => BEST_FT.includes(p.role)) || team.players[0];
    }
    this.state = 'freeThrow';
    this.inboundPassRequired = false;
    this.inbounder = null;
    this.ft = {
      teamId,
      count,
      index: 0,
      shooter,
      phase: 'setup',
      timer: 1.2,
      results: [],
      lastMade: false,
    };
    this.cancelCharge();
    this.pendingFreeThrows = null;
    this.layoutFreeThrows(team, shooter);
    this.ai?.resetAll?.();
    this.ball.reset(new THREE.Vector3(shooter.pos.x, 1.2, shooter.pos.z));
    this.ball.giveTo(shooter);
    this.ball.state = 'held';
    this.shotClock = 24;
    this.shotClockExpired = false;
    this.setControlled(teamId === 'home' ? shooter : this.nearestHomeDefender(shooter));
    this.ui?.toast(
      `罚球 ${this.ft.index + 1} / ${count}`,
      'foul',
      `${shooter.name} 走上罚球线`
    );
    this.audio?.whistle();
    this.logEvent('freeThrows', { team: teamId, count, shooter: shooter.name });
    this.updatePlayerFlags();
  }

  layoutFreeThrows(team, shooter) {
    const attack = team.attack;
    const opponent = this.teams[team.id === 'home' ? 'away' : 'home'];
    const ftX = attack * COURT.ftX;
    const laneX = attack * (COURT.ftX + 1.3);
    shooter.setPosition(ftX, 0);
    shooter.faceToward(attack * COURT.rimX, 0, true);
    shooter.action = null;
    shooter.state = 'idle';
    shooter.hasBall = false;
    const offSlots = [
      [laneX + attack * 1.2, 2.9],
      [laneX + attack * 2.5, -2.9],
      [laneX + attack * 3.8, 2.9],
      [laneX + attack * 5.0, -2.9],
    ];
    let oi = 0;
    for (const p of team.players) {
      if (p === shooter) continue;
      const s = offSlots[oi++] || offSlots[0];
      p.setPosition(clamp(s[0], -COURT.halfL + 0.5, COURT.halfL - 0.5), s[1]);
      p.faceToward(attack * COURT.rimX, 0, true);
      p.action = null;
      p.state = 'idle';
      p.hasBall = false;
    }
    const defSlots = [
      [laneX + attack * 0.3, 2.9],
      [laneX + attack * 1.6, -2.9],
      [laneX + attack * 3.0, 2.9],
      [laneX + attack * 4.2, -2.9],
    ];
    opponent.players.forEach((p, i) => {
      const s = defSlots[i] || defSlots[0];
      p.setPosition(clamp(s[0], -COURT.halfL + 0.5, COURT.halfL - 0.5), s[1]);
      p.faceToward(ftX, 0, true);
      p.action = null;
      p.state = 'defense';
      p.hasBall = false;
    });
  }

  freeThrowUpdate(dt) {
    const ft = this.ft;
    if (!ft) {
      this.state = 'live';
      return;
    }
    for (const p of this.allPlayers) {
      p.input.set(0, 0);
      p.sprint = false;
      p.update(dt, this);
    }
    this.updatePendingActions(dt);
    this.ball.update(dt, this);

    if (ft.phase === 'setup') {
      ft.timer -= dt;
      if (ft.timer <= 0) {
        this.beginFreeThrowAttempt();
      }
      return;
    }
    if (ft.phase === 'shoot') {
      if (this.ball.state === 'shot') ft.phase = 'flight';
      ft.timer += dt;
      if (ft.timer > 2.4) {
        // safety net if the launch didn't occur
        ft.phase = 'result';
        ft.timer = 1.0;
      }
      return;
    }
    if (ft.phase === 'flight') {
      ft.timer += dt;
      if (ft.timer > 3.2) {
        ft.phase = 'result';
        ft.timer = 0.8;
      }
      return;
    }
    if (ft.phase === 'result') {
      ft.timer -= dt;
      if (ft.timer > 0) return;
      ft.index++;
      if (ft.index >= ft.count) {
        this.finishFreeThrows();
      } else {
        ft.phase = 'setup';
        ft.timer = 1.0;
        this.ball.reset(new THREE.Vector3(ft.shooter.pos.x, 1.2, ft.shooter.pos.z));
        this.ball.giveTo(ft.shooter);
        this.ball.state = 'held';
        ft.shooter.state = 'idle';
        this.ui?.toast(
          `罚球 ${ft.index + 1} / ${ft.count}`,
          'foul',
          `${ft.shooter.name} 第二次机会`
        );
      }
    }
  }

  beginFreeThrowAttempt() {
    const ft = this.ft;
    const shooter = ft.shooter;
    if (!shooter) {
      ft.phase = 'result';
      ft.timer = 0.5;
      return;
    }
    shooter.beginShot('freeThrow');
    const makeChance = clamp(0.8 + (shooter.attrs.mid - 65) * 0.004, 0.66, 0.94);
    const willMake = this.rng() < makeChance;
    const attack = shooter.team.attack;
    const hoopX = attack * COURT.rimX;
    const target = new THREE.Vector3(
      hoopX + (willMake ? rand(this.rng, -0.02, 0.02) : rand(this.rng, 0.18, 0.42) * (this.rng() < 0.5 ? -1 : 1)),
      COURT.rimHeight,
      willMake ? 0 : rand(this.rng, 0.16, 0.4) * (this.rng() < 0.5 ? -1 : 1)
    );
    shooter.pendingShot = {
      kind: 'freeThrow',
      points: 1,
      willMake,
      target,
      flightTime: 0.74,
      apexHeight: COURT.rimHeight + 1.0,
      releaseQuality: 0.7,
      makeChance,
      three: false,
      isFreeThrow: true,
      blockedBy: null,
      blockChance: 0,
      foulDefender: null,
    };
    this.ball.state = 'held';
    this.ball.owner = shooter;
    shooter.stats.fta++;
    shooter.team.fta++;
    ft.phase = 'shoot';
    ft.timer = 0;
    this.logEvent('freeThrowAttempt', { player: shooter.name, willMake });
  }

  freeThrowMade(ball, shot) {
    const ft = this.ft;
    if (!ft) return;
    const shooter = shot.shooter;
    shooter.stats.ftm++;
    shooter.stats.points++;
    shooter.team.ftm++;
    shooter.team.score++;
    this.applyPlusMinus(shooter.team.id, 1);
    ft.results.push(true);
    ft.lastMade = true;
    ft.phase = 'result';
    ft.timer = 0.95;
    this.audio?.swish();
    this.audio?.cheer(0.25);
    this.app.court?.net(shooter.team.attack);
    this.ui?.toast('罚球命中', 'score', `${shooter.name} · ${ft.index + 1}/${ft.count}`);
    this.logEvent('freeThrowMade', { player: shooter.name });
  }

  freeThrowMissed(ball, shot) {
    const ft = this.ft;
    if (!ft) return;
    ft.results.push(false);
    ft.lastMade = false;
    ft.phase = 'result';
    ft.timer = 0.95;
    this.ui?.toast('罚球不中', 'info', `${ft.shooter.name} · ${ft.index + 1}/${ft.count}`);
    this.logEvent('freeThrowMissed', { player: ft.shooter.name });
  }

  finishFreeThrows() {
    const ft = this.ft;
    this.ft = null;
    if (!ft) return;
    const team = this.teams[ft.teamId];
    const attack = team.attack;
    const other = ft.teamId === 'home' ? 'away' : 'home';
    if (this.clock <= 0) {
      this.endQuarter();
      return;
    }
    if (ft.lastMade) {
      this.startInbound(other, { x: attack * (COURT.halfL - 0.75), z: 0 }, 'ft');
    } else {
      // Live rebound on a missed final free throw.
      this.state = 'live';
      this.possession = null;
      this.shotClock = 24;
      this.lastShot = null;
      const rimX = attack * COURT.rimX;
      this.ball.reset(new THREE.Vector3(rimX - attack * 0.6, 2.3, rand(this.rng, -0.5, 0.5)));
      this.ball.setLoose(
        this.ball.pos.clone(),
        new THREE.Vector3(rand(this.rng, -1.2, 1.2), 1.2, rand(this.rng, -1.5, 1.5))
      );
      this.ball.mesh.visible = true;
      this.lastLooseAt = this.gameTime;
      this.pickupBlockUntil = this.gameTime + 0.15;
      this.setPossession(other, { shotClock: 24 });
      this.possession = null;
      this.setControlled(this.nearestHomeDefender(this.ball.pos));
      this.ui?.toast('罚球不中 · 抢篮板！', 'info', '');
      this.logEvent('ftRebound', {});
    }
    this.updatePlayerFlags();
  }

  // -------------------------------------------------------------------------
  // Fouls
  // -------------------------------------------------------------------------
  callFoul(teamId, player, type = 'reach') {
    if (this.state !== 'live') return;
    const team = this.teams[teamId];
    const offenseId = teamId === 'home' ? 'away' : 'home';
    const offense = this.teams[offenseId];
    player.stats.fouls++;
    team.fouls++;
    this.stats.fouls++;
    this.cancelCharge();
    this.audio?.whistle();
    this.ui?.toast('防守犯规', 'foul', `${player.name} · 团队犯规 ${team.fouls}`);
    this.logEvent('foul', { team: teamId, player: player.name, type });
    this.state = 'dead';
    this.ball.state = 'dead';
    this.ball.mesh.visible = false;
    this.ball.shadow.visible = false;
    this.deadTimer = 1.2;
    if (team.fouls >= 5) {
      const shooter =
        offense.players.find((p) => BEST_FT.includes(p.role)) || offense.players[0];
      this.pendingFreeThrows = { teamId: offenseId, count: 2, shooter, reason: 'bonus' };
      this.pendingInbound = null;
      this.ui?.toast('团队犯规已满 · 两罚', 'foul', `${offense.name} 获得罚球`);
    } else {
      const spot = this.ball.owner?.pos || this.ball.pos;
      this.pendingInbound = {
        teamId: offenseId,
        spot: {
          x: clamp(spot.x, -COURT.halfL + 0.6, COURT.halfL - 0.6),
          z: clamp(spot.z, -COURT.halfW + 0.6, COURT.halfW - 0.6),
        },
        reason: 'foul',
      };
      this.pendingFreeThrows = null;
    }
    this.uiWarning = '';
    this.updatePlayerFlags();
  }

  // -------------------------------------------------------------------------
  // Period flow
  // -------------------------------------------------------------------------
  updateArenaMood(dt) {
    this.arenaMsgTimer -= dt;
    if (this.arenaMsgTimer > 0) return;
    this.arenaMsgTimer = 3.2;
    if (this.state === 'gameover') {
      this.arenaMessage = 'FINAL';
    } else if (this.state === 'scored') {
      this.arenaMessage = 'BUCKET!';
    } else if (this.state === 'freeThrow') {
      this.arenaMessage = 'FREE THROW';
    } else if (this.possession === 'home') {
      this.arenaMessage = this.teamOnRun('home') ? 'STORM RUN!' : "LET'S GO STORM";
    } else if (this.possession === 'away') {
      this.arenaMessage = 'DEFENSE';
    } else {
      this.arenaMessage = 'LOOSE BALL';
    }
  }

  teamOnRun(teamId) {
    const team = this.teams[teamId];
    const other = this.teams[teamId === 'home' ? 'away' : 'home'];
    return team.score - other.score > 8;
  }

  endQuarter() {
    if (this.state === 'quarterBreak' || this.state === 'gameover') return;
    this.state = 'quarterBreak';
    this.cancelCharge();
    this.ball.state = 'dead';
    this.ball.mesh.visible = false;
    this.ball.shadow.visible = false;
    this.clock = 0;
    this.shotClock = 0;
    this.uiWarning = '';
    this.audio?.buzzer();
    this.audio?.cheer(0.5);
    this.announce(
      this.quarter === 2 ? '上半场结束，进入中场休息。' : `第 ${this.quarter} 节结束。`
    );
    this.logEvent('quarterEnd', { quarter: this.quarter, home: this.teams.home.score, away: this.teams.away.score });
    const home = this.teams.home;
    const away = this.teams.away;

    if (this.quarter >= 4) {
      if (home.score === away.score) {
        this.ui?.showBreak({
          kicker: this.quarter === 4 ? 'END OF REGULATION' : 'OVERTIME',
          title: this.quarter === 4 ? '四节战平 · 进入加时' : '加时战平 · 再战加时',
          home: home.score,
          away: away.score,
          homeName: home.shortName,
          awayName: away.shortName,
          extra: '加时赛 · 4 分钟',
          nextLabel: '开始加时',
        });
      } else {
        this.endGame();
      }
      return;
    }
    if (this.quarter === 2) {
      this.app.arena?.startHalftimeShow?.(14);
      this.app.cameraRig?.setMode?.('show');
    }
    this.ui?.showBreak({
      kicker: this.quarter === 2 ? 'HALFTIME SHOW' : 'END OF QUARTER',
      title: this.quarter === 2 ? '中场表演' : `第 ${this.quarter} 节结束`,
      home: home.score,
      away: away.score,
      homeName: home.shortName,
      awayName: away.shortName,
      extra: this.quarter === 2 ? 'COURTSTORM 拉拉队 · 灯光秀 · 观众人浪' : `第 ${this.quarter + 1} 节即将开始`,
      nextLabel: '继续比赛',
    });
  }

  continueAfterBreak() {
    if (this.state !== 'quarterBreak') return;
    this.quarter++;
    const isOt = this.quarter > 4;
    this.clock = isOt ? 4 * 60 : this.quarterMinutes * 60;
    this.shotClock = 24;
    this.teams.home.fouls = 0;
    this.teams.away.fouls = 0;
    this.paintTimers.clear();
    this.pendingQuarterEnd = false;
    this.pendingInbound = null;
    this.pendingFreeThrows = null;
    this.assistInfo = null;
    this.lastShot = null;
    this.lastShotTeam = null;
    this.ui?.hideBreak();
    this.app.arena?.stopHalftimeShow?.();
    this.app.cameraRig?.setMode?.(this.settings.camera === 'high' ? 'high' : 'third');
    const teamId = this.possessArrow;
    this.possessArrow = teamId === 'home' ? 'away' : 'home';
    const attack = this.teams[teamId].attack;
    this.startInbound(teamId, { x: -attack * (COURT.halfL - 1.1), z: 0 }, 'quarter');
    this.ui?.toast(
      isOt ? `加时 ${this.quarter - 4} 开始` : `第 ${this.quarter} 节开始`,
      'info',
      `${this.teams[teamId].name} 球权`
    );
    this.logEvent('quarterStart', { quarter: this.quarter, possession: teamId });
  }

  endGame() {
    if (this.state === 'gameover') return;
    this.state = 'gameover';
    this.clock = 0;
    this.shotClock = 0;
    this.ball.state = 'dead';
    this.ball.mesh.visible = false;
    this.ball.shadow.visible = false;
    this.cancelCharge();
    this.audio?.buzzer();
    this.audio?.cheer(1);
    this.app.arena?.setExcitement(1.2);
    this.app.arena?.triggerLightShow?.();
    this.app.arena?.startConfetti?.(8);
    this.arenaMessage = 'FINAL';
    this.logEvent('gameOver', {
      home: this.teams.home.score,
      away: this.teams.away.score,
    });
    this.ui?.showEnd(this.getSummary());
    this.app.ui?.setTouchVisible(false);
    this.updatePlayerFlags();
  }

  // -------------------------------------------------------------------------
  // UI helpers / summary
  // -------------------------------------------------------------------------
  updateUIExtras() {
    if (this.state !== 'live' || !this.controlled) {
      this.uiWarning = '';
      return;
    }
    if (this.inboundPassRequired && this.ball.owner === this.controlled) {
      this.uiWarning = `发球 · ${this.inboundCountdown.toFixed(1)}s 内传球 · 发球人不可移动`;
      return;
    }
    const paint = this.paintTimers.get(this.controlled) || 0;
    if (paint > 2.05) {
      this.uiWarning = `禁区 3 秒警告 · ${Math.max(0, 3 - paint).toFixed(1)}s`;
    } else if (!this.frontcourtEstablished && this.possession === 'home' && this.backcourtTimer < 4.2) {
      this.uiWarning = `8 秒推进 · ${this.backcourtTimer.toFixed(1)}s`;
    } else {
      this.uiWarning = '';
    }
  }

  get periodLabel() {
    return this.quarter <= 4 ? `第 ${this.quarter} 节` : `加时 ${this.quarter - 4}`;
  }

  get periodShort() {
    return this.quarter <= 4 ? `Q${this.quarter}` : `OT${this.quarter - 4}`;
  }

  get hudState() {
    const clock =
      this.clock < 60 ? formatClockTenths(this.clock) : formatClock(this.clock);
    return {
      home: { name: this.teams.home.name, score: this.teams.home.score },
      away: { name: this.teams.away.name, score: this.teams.away.score },
      homeScore: this.teams.home.score,
      awayScore: this.teams.away.score,
      quarter: this.quarter,
      periodLabel: this.periodShort,
      clock,
      shotClock: Math.max(0, Math.ceil(this.shotClock)),
      homeFouls: this.teams.home.fouls,
      awayFouls: this.teams.away.fouls,
    };
  }

  getSummary() {
    const teams = ['home', 'away'].map((id) => {
      const team = this.teams[id];
      const players = team.players.map((p) => ({
        name: p.name,
        number: p.number,
        role: p.role,
        points: p.stats.points,
        rebounds: p.stats.rebounds,
        assists: p.stats.assists,
        steals: p.stats.steals,
        blocks: p.stats.blocks,
        fouls: p.stats.fouls,
        turnovers: p.stats.turnovers,
        plusMinus: p.stats.plusMinus,
        fgm: p.stats.fgm,
        fga: p.stats.fga,
        tpm: p.stats.tpm,
        tpa: p.stats.tpa,
        ftm: p.stats.ftm,
        fta: p.stats.fta,
      }));
      const sum = (key) => players.reduce((a, p) => a + p[key], 0);
      return {
        id,
        name: team.name,
        abbr: team.abbr,
        score: team.score,
        players,
        rebounds: sum('rebounds'),
        assists: sum('assists'),
        steals: sum('steals'),
        blocks: sum('blocks'),
        turnovers: team.turnovers,
        fgm: sum('fgm'),
        fga: sum('fga'),
        tpm: sum('tpm'),
        tpa: sum('tpa'),
        ftm: sum('ftm'),
        fta: sum('fta'),
      };
    });
    let mvp = null;
    for (const team of teams) {
      for (const p of team.players) {
        const score =
          p.points + p.rebounds * 1.2 + p.assists * 1.5 + p.steals * 2 + p.blocks * 2 + p.tpm * 0.5;
        if (!mvp || score > mvp.score) {
          mvp = { ...p, score, teamName: team.name };
        }
      }
    }
    let winnerName = null;
    if (this.teams.home.score > this.teams.away.score) winnerName = this.teams.home.name;
    else if (this.teams.away.score > this.teams.home.score) winnerName = this.teams.away.name;
    return {
      homeScore: this.teams.home.score,
      awayScore: this.teams.away.score,
      winnerName,
      teams,
      mvp,
    };
  }

  // -------------------------------------------------------------------------
  // Misc
  // -------------------------------------------------------------------------
  applyPlusMinus(teamId, points) {
    const team = this.teams[teamId];
    const other = this.teams[teamId === 'home' ? 'away' : 'home'];
    for (const p of team.players) p.stats.plusMinus += points;
    for (const p of other.players) p.stats.plusMinus -= points;
  }

  announce(text) {
    this.ui?.commentary(text);
    this.audio?.paChime();
  }

  logEvent(type, data) {
    this.eventLog.push({ type, ...data, t: +this.gameTime.toFixed(2), quarter: this.quarter });
    if (this.eventLog.length > 300) this.eventLog.shift();
  }

  updatePlayerFlags() {
    for (const p of this.allPlayers) {
      p.controlled = p === this.controlled;
      p.isUser = p === this.controlled;
      p.showTag = p.team.id === 'home' && p !== this.controlled && this.state === 'live';
    }
  }

  dispose() {
    for (const p of this.allPlayers) {
      this.scene.remove(p.root);
      this.scene.remove(p.marker);
      this.scene.remove(p.tag);
      this.scene.remove(p.chevron);
      this.scene.remove(p.shadow);
      p.root.traverse((o) => {
        if (o.isMesh) {
          o.geometry?.dispose?.();
          if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose?.());
          else o.material?.dispose?.();
        }
      });
      p.marker.geometry?.dispose?.();
      p.marker.material?.dispose?.();
      p.tag.material?.map?.dispose?.();
      p.tag.material?.dispose?.();
      p.chevron.geometry?.dispose?.();
      p.chevron.material?.dispose?.();
      p.shadow.geometry?.dispose?.();
      p.shadow.material?.dispose?.();
    }
    this.scene.remove(this.ball.mesh);
    this.scene.remove(this.ball.shadow);
    this.scene.remove(this.ball.trailLine);
    this.ball.mesh.geometry?.dispose?.();
    this.ball.material?.dispose?.();
    this.ball.shadow.geometry?.dispose?.();
    this.ball.shadow.material?.dispose?.();
    this.ball.trailLine.geometry?.dispose?.();
    this.ball.trailLine.material?.dispose?.();
    this.allPlayers.length = 0;
    this.ai = null;
    this.challengeMode?.dispose?.();
    this.challengeMode = null;
    this.shotMeter?.dispose?.();
    this.shotMeter = null;
    this.replay?.dispose?.();
  }
}
