// DOM interface: menu, HUD, pause, quarter breaks, final box score, toasts and
// the mobile touch layer.
import { formatClock, formatClockTenths } from '../utils/math.js';

const $ = (id) => document.getElementById(id);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export class UI {
  constructor(app) {
    this.app = app;
    this.last = {};
    this.toastTimer = null;
    this.feedbackTimer = null;
    this.warningText = '';
    this.cache();
    this.bindMenu();
    this.bindPause();
    this.bindEnd();
    this.syncSettings();
  }

  cache() {
    this.el = {
      hud: $('hud'),
      homeAbbr: $('sb-home-abbr'),
      homeName: $('sb-home-name'),
      homeScore: $('sb-home-score'),
      homeFouls: $('sb-home-fouls'),
      awayAbbr: $('sb-away-abbr'),
      awayName: $('sb-away-name'),
      awayScore: $('sb-away-score'),
      awayFouls: $('sb-away-fouls'),
      period: $('sb-period'),
      clock: $('sb-clock'),
      shotClock: $('sb-shot-clock'),
      shotClockNum: $('sb-shot-clock').querySelector('span'),
      possessionBadge: $('possession-badge'),
      pcNumber: $('pc-number'),
      pcName: $('pc-name'),
      pcRole: $('pc-role'),
      pcPoints: $('pc-points'),
      pcAssists: $('pc-assists'),
      pcRebounds: $('pc-rebounds'),
      pcStamina: $('pc-stamina'),
      shotMeter: $('shot-meter'),
      meterFill: $('meter-fill'),
      meterTip: $('meter-tip'),
      toast: $('toast'),
      commentary: $('commentary'),
      commentaryText: $('commentary-text'),
      warning: $('warning'),
      actionHints: $('action-hints'),
      touch: $('touch-controls'),
      menu: $('screen-menu'),
      pause: $('screen-pause'),
      break: $('screen-break'),
      end: $('screen-end'),
      loading: $('loading'),
      loadingText: $('loading-text'),
      loadingProgress: $('loading-progress'),
      fatal: $('fatal'),
      fatalMessage: $('fatal-message'),
      btnSound: $('btn-sound'),
      btnHighlight: $('btn-highlight'),
      replayOverlay: $('replay-overlay'),
      replayLabel: $('replay-label'),
      replayMode: $('replay-mode'),
      replayProgress: $('replay-progress'),
      minimap: $('minimap'),
      minimapPos: $('minimap-pos'),
      touchShoot: document.querySelector('.touch-btn.shoot'),
      touchPass: document.querySelector('.touch-btn.pass'),
      touchSteal: document.querySelector('.touch-btn.steal'),
      touchBlock: document.querySelector('.touch-btn.block'),
      pauseScore: $('pause-score'),
      pauseBoxscore: $('pause-boxscore'),
      challengeHud: $('challenge-hud'),
      challengeMode: $('challenge-mode'),
      challengeTimer: $('challenge-timer'),
      challengeScore: $('challenge-score'),
      challengeAttempts: $('challenge-attempts'),
      challengeHint: $('challenge-hint'),
      challengeEnd: $('screen-challenge-end'),
      challengeEndTitle: $('challenge-end-title'),
      challengeEndScore: $('challenge-end-score'),
      challengeEndDetail: $('challenge-end-detail'),
      breakKicker: $('break-kicker'),
      breakTitle: $('break-title'),
      breakScore: $('break-score'),
      breakStats: $('break-stats'),
      endTitle: $('end-title'),
      endScore: $('end-score'),
      endMvp: $('end-mvp'),
      boxscore: $('boxscore'),
    };
  }

  // -------------------------------------------------------------------------
  bindMenu() {
    $('btn-start').addEventListener('click', () => {
      this.app.audio.init();
      this.app.audio.uiClick();
      this.app.startGame();
    });
    $('btn-challenges').addEventListener('click', () => this.togglePanel('panel-challenge'));
    for (const card of document.querySelectorAll('[data-challenge]')) {
      card.addEventListener('click', () => {
        this.togglePanel('panel-challenge');
        this.app.startChallenge(card.dataset.challenge);
      });
    }
    $('btn-challenge-exit').addEventListener('click', () => this.app.quitToMenu());
    $('btn-challenge-retry').addEventListener('click', () =>
      this.app.startChallenge(this.app.challengeType || 'three')
    );
    $('btn-challenge-menu').addEventListener('click', () => this.app.quitToMenu());
    $('btn-howto').addEventListener('click', () => this.togglePanel('panel-howto'));
    $('btn-about').addEventListener('click', () => this.togglePanel('panel-about'));
    $('btn-appearance').addEventListener('click', () => this.togglePanel('panel-appearance'));
    for (const close of document.querySelectorAll('[data-close]')) {
      close.addEventListener('click', () => {
        $(close.dataset.close).classList.add('hidden');
      });
    }
    for (const group of document.querySelectorAll('[data-setting]')) {
      const key = group.dataset.setting;
      for (const chip of group.querySelectorAll('.chip')) {
        chip.addEventListener('click', () => {
          this.app.audio.init();
          this.app.audio.uiClick();
          if (key === 'sound' || key === 'music' || key === 'replays') {
            this.app.setSetting(key, chip.dataset.value === 'on');
          } else if (key === 'quarterMinutes' || key === 'kitHome' || key === 'kitAway' || key === 'shoeTone') {
            this.app.setSetting(key, Number(chip.dataset.value));
          } else {
            this.app.setSetting(key, chip.dataset.value);
          }
          this.syncSettings();
        });
      }
    }
    $('btn-continue').addEventListener('click', () => {
      this.app.game?.continueAfterBreak();
      this.hideBreak();
      this.app.audio.uiClick();
    });
    $('btn-skip-replay').addEventListener('click', () => this.app.game?.skipReplay?.());
    $('btn-pause').addEventListener('click', () => this.app.togglePause());
    $('btn-sound').addEventListener('click', () => {
      this.app.setSetting('sound', !this.app.settings.sound);
      this.syncSettings();
    });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && !this.el.break.classList.contains('hidden')) {
        e.preventDefault();
        this.app.game?.continueAfterBreak();
        this.hideBreak();
      }
    });
  }

  togglePanel(id) {
    const panel = $(id);
    panel.classList.toggle('hidden');
  }

  bindPause() {
    $('btn-resume').addEventListener('click', () => this.app.togglePause(false));
    $('btn-restart').addEventListener('click', () => {
      this.app.startGame();
    });
    $('btn-quit').addEventListener('click', () => this.app.quitToMenu());
  }

  bindEnd() {
    $('btn-highlight').addEventListener('click', () => this.app.game?.playHighlight?.());
    $('btn-rematch').addEventListener('click', () => this.app.startGame());
    $('btn-menu').addEventListener('click', () => this.app.quitToMenu());
  }

  syncSettings() {
    const s = this.app.settings;
    for (const group of document.querySelectorAll('[data-setting]')) {
      const key = group.dataset.setting;
      let value = s[key];
      if (key === 'sound') value = s.sound ? 'on' : 'off';
      if (key === 'music') value = s.music ? 'on' : 'off';
      if (key === 'replays') value = s.replays !== false ? 'on' : 'off';
      for (const chip of group.querySelectorAll('.chip')) {
        chip.classList.toggle('active', String(chip.dataset.value) === String(value));
      }
    }
    this.el.btnSound.textContent = s.sound ? '♪' : '×';
    this.el.btnSound.classList.toggle('muted', !s.sound);
  }

  // -------------------------------------------------------------------------
  setLoadingProgress(p, text) {
    this.el.loadingProgress.style.width = `${Math.round(p * 100)}%`;
    if (text) this.el.loadingText.textContent = text;
  }

  hideLoading() {
    this.el.loading.classList.add('hidden');
  }

  showMenu() {
    this.hideReplay();
    this.el.commentary?.classList.remove('show');
    this.el.menu.classList.remove('hidden');
    this.el.hud.classList.add('hidden');
    this.hidePause();
    this.hideBreak();
    this.hideEnd();
    this.hideChallengeHud();
    this.hideChallengeEnd();
    this.el.touch.classList.add('hidden');
  }

  hideMenu() {
    this.el.menu.classList.add('hidden');
  }

  showHUD() {
    this.el.hud.classList.remove('hidden', 'faded');
  }

  hideHUD() {
    this.el.hud.classList.add('hidden');
  }

  fadeHUD(fade) {
    this.el.hud.classList.toggle('faded', fade);
  }

  showPause(game) {
    this.el.pause.classList.remove('hidden');
    const score = game
      ? `${game.teams.home.score} : ${game.teams.away.score}`
      : '0 : 0';
    this.el.pauseScore.textContent = score;
    this.renderPauseStats(game);
  }

  renderPauseStats(game) {
    if (!this.el.pauseBoxscore || !game) return;
    const rows = [];
    for (const id of ['home', 'away']) {
      const team = game.teams[id];
      rows.push(`<tr class="pause-team-row ${id}-row"><td colspan="9">${team.abbr} · ${team.name} · ${team.score} 分</td></tr>`);
      for (const p of team.players) {
        const pm = p.stats.plusMinus || 0;
        const pmClass = pm > 0 ? 'pm-pos' : pm < 0 ? 'pm-neg' : 'pm-zero';
        const pmText = pm > 0 ? `+${pm}` : `${pm}`;
        rows.push(`
          <tr class="${id}-row">
            <td><span class="team-tag">${p.number}</span> ${p.name} <span class="team-tag">${p.role}</span></td>
            <td>${p.stats.points}</td>
            <td>${p.stats.rebounds}</td>
            <td>${p.stats.assists}</td>
            <td>${p.stats.steals}</td>
            <td>${p.stats.blocks}</td>
            <td>${p.stats.turnovers}</td>
            <td>${p.stats.fgm}-${p.stats.fga}</td>
            <td class="${pmClass}">${pmText}</td>
          </tr>
        `);
      }
    }
    this.el.pauseBoxscore.innerHTML = `
      <thead>
        <tr>
          <th style="text-align:left">球员</th><th>分</th><th>板</th><th>助</th><th>断</th><th>帽</th><th>TO</th><th>FG</th><th>+/-</th>
        </tr>
      </thead>
      <tbody>${rows.join('')}</tbody>
    `;
    this.el.pauseBoxscore.parentElement.scrollTop = 0;
  }

  hidePause() {
    this.el.pause.classList.add('hidden');
  }

  showBreak(info) {
    this.el.break.classList.remove('hidden');
    const isHalftime = info.kicker === 'HALFTIME SHOW';
    this.el.break.classList.toggle('halftime', isHalftime);
    document.body.classList.add('break-active');
    if (isHalftime) this.fadeHUD(true);
    this.el.breakKicker.textContent = info.kicker || 'END OF QUARTER';
    this.el.breakTitle.textContent = info.title || '第 1 节结束';
    this.el.breakScore.textContent = `${info.home} : ${info.away}`;
    this.el.breakStats.innerHTML = `
      <span>${info.homeName} <b>${info.home}</b></span>
      <span>${info.awayName} <b>${info.away}</b></span>
      ${info.extra ? `<span>${info.extra}</span>` : ''}
    `;
    $('btn-continue').textContent = info.nextLabel || '继续比赛';
  }

  hideBreak() {
    this.el.break.classList.add('hidden');
    this.el.break.classList.remove('halftime');
    document.body.classList.remove('break-active');
    this.fadeHUD(false);
  }

  showEnd(summary) {
    this.el.end.classList.remove('hidden');
    this.hidePause();
    this.hideBreak();
    this.el.touch.classList.add('hidden');
    this.hideHUD();
    this.el.endTitle.textContent = summary.winnerName ? `${summary.winnerName} 获胜` : '比赛结束';
    this.el.endScore.textContent = `${summary.homeScore} : ${summary.awayScore}`;
    this.el.endMvp.innerHTML = summary.mvp
      ? `全场最佳：<b>${summary.mvp.name}</b> · ${summary.mvp.teamName} · ${summary.mvp.points} 分 ${summary.mvp.rebounds} 篮板 ${summary.mvp.assists} 助攻`
      : '';
    const highlights = this.app.game?.replay?.highlights?.length || 0;
    this.el.btnHighlight.classList.toggle('hidden', highlights === 0);
    this.el.btnHighlight.textContent = highlights > 1 ? `观看本场最佳镜头（${highlights}）` : '观看本场最佳镜头';
    this.renderBoxScore(summary);
  }

  hideEnd() {
    this.el.end.classList.add('hidden');
  }

  renderBoxScore(summary) {
    const rows = [];
    for (const team of summary.teams) {
      for (const p of team.players) {
        rows.push(`
          <tr class="${team.id}-row">
            <td><span class="team-tag">${team.abbr}</span> ${p.name} <span class="team-tag">#${p.number}</span></td>
            <td>${p.points}</td>
            <td>${p.rebounds}</td>
            <td>${p.assists}</td>
            <td>${p.steals}</td>
            <td>${p.blocks}</td>
            <td>${p.turnovers}</td>
            <td>${p.fgm}-${p.fga}</td>
            <td>${p.tpm}-${p.tpa}</td>
            <td>${p.ftm}-${p.fta}</td>
            <td class="${p.plusMinus > 0 ? 'pm-pos' : p.plusMinus < 0 ? 'pm-neg' : 'pm-zero'}">${
              p.plusMinus > 0 ? '+' + p.plusMinus : p.plusMinus
            }</td>
          </tr>
        `);
      }
      rows.push(`
        <tr class="team-total">
          <td>${team.name} 全队</td>
          <td>${team.score}</td>
          <td>${team.rebounds}</td>
          <td>${team.assists}</td>
          <td>${team.steals}</td>
          <td>${team.blocks}</td>
          <td>${team.turnovers}</td>
          <td>${team.fgm}-${team.fga}</td>
          <td>${team.tpm}-${team.tpa}</td>
          <td>${team.ftm}-${team.fta}</td>
          <td></td>
        </tr>
      `);
    }
    this.el.boxscore.innerHTML = `
      <thead>
        <tr>
          <th style="text-align:left">球员</th><th>分</th><th>板</th><th>助</th><th>断</th><th>帽</th><th>TO</th>
          <th>FG</th><th>3PT</th><th>FT</th><th>+/-</th>
        </tr>
      </thead>
      <tbody>${rows.join('')}</tbody>
    `;
    this.el.boxscore.parentElement.scrollTop = 0;
  }

  showChallengeHud(snapshot) {
    if (!this.el.challengeHud) return;
    this.el.challengeHud.classList.remove('hidden');
    this.updateChallengeHud(snapshot);
  }

  updateChallengeHud(snapshot) {
    if (!snapshot || !this.el.challengeHud) return;
    const isOne = snapshot.type === 'one';
    this.el.challengeMode.textContent = snapshot.label;
    this.el.challengeTimer.textContent = Math.max(0, snapshot.timeLeft).toFixed(1);
    this.el.challengeScore.textContent = String(snapshot.score ?? 0);
    if (snapshot.type === 'three' || snapshot.type === 'dunk') {
      this.el.challengeAttempts.textContent = `命中 ${snapshot.makes} / 出手 ${snapshot.attempts}`;
    } else {
      this.el.challengeAttempts.textContent = `目标 ${snapshot.target} 分`;
    }
    this.el.challengeHint.textContent = snapshot.hint || '';
    this.el.challengeHud.classList.toggle('challenge-finished', !!snapshot.finished);
  }

  hideChallengeHud() {
    this.el.challengeHud?.classList.add('hidden');
  }

  showChallengeEnd(result) {
    this.hideChallengeHud();
    this.el.challengeEnd.classList.remove('hidden');
    this.el.challengeEndTitle.textContent = `${result.label}结束`;
    this.el.challengeEndScore.textContent = String(result.score ?? 0);
    const reason =
      result.reason === 'time'
        ? '时间到'
        : result.reason === 'target'
          ? '达到目标得分'
          : result.reason === 'attempts'
            ? '机会用尽'
            : '挑战完成';
    this.el.challengeEndDetail.textContent =
      result.type === 'three' || result.type === 'dunk'
        ? `${reason} · 命中 ${result.makes} / 出手 ${result.attempts}`
        : `${reason} · 得分 ${result.score} · 出手 ${result.attempts}`;
    this.el.touch.classList.add('hidden');
  }

  hideChallengeEnd() {
    this.el.challengeEnd?.classList.add('hidden');
  }

  showReplay(label = '高光回放', buzzer = false) {
    this.el.replayOverlay.classList.remove('hidden');
    this.el.replayOverlay.classList.toggle('buzzer', !!buzzer);
    this.el.replayLabel.textContent = label;
    this.el.replayMode.textContent = buzzer ? 'BUZZER BEATER · SLOW MOTION' : 'SLOW MOTION';
    this.el.replayMode.style.color = buzzer ? '#ffe08a' : '#f6c453';
    this.el.replayProgress.style.width = '0%';
    document.body.classList.add('replay-active');
  }

  updateReplayProgress(p) {
    this.el.replayProgress.style.width = `${Math.round(clamp01(p) * 100)}%`;
  }

  hideReplay() {
    this.el.replayOverlay.classList.add('hidden');
    document.body.classList.remove('replay-active');
  }

  setTouchVisible(visible) {
    this.el.touch.classList.toggle('hidden', !visible);
    if (visible) this.el.touch.classList.add('enabled');
    this.el.hud.classList.toggle('touch-mode', !!visible);
  }

  // -------------------------------------------------------------------------
  commentary(text, duration = 3.2) {
    if (!this.el.commentary) return;
    clearTimeout(this.commentaryTimer);
    this.el.commentaryText.textContent = text;
    this.el.commentary.classList.add('show');
    this.commentaryTimer = setTimeout(() => {
      this.el.commentary.classList.remove('show');
    }, duration * 1000);
  }

  toast(text, kind = 'info', sub = '') {
    const el = this.el.toast;
    el.className = `toast show ${kind}`;
    el.innerHTML = `${text}${sub ? `<span class="sub">${sub}</span>` : ''}`;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      el.classList.remove('show');
    }, 2300);
  }

  showShotFeedback(quality, points) {
    clearTimeout(this.feedbackTimer);
    this.el.shotMeter.classList.remove('hidden');
    this.el.meterFill.style.width = '100%';
    const tip = this.el.meterTip;
    tip.classList.remove('perfect', 'bad');
    if (quality >= 0.66) {
      tip.textContent = '完美出手 · PERFECT RELEASE';
      tip.classList.add('perfect');
    } else if (quality >= 0.35) {
      tip.textContent = '出手时机不错';
    } else {
      tip.textContent = '出手时机不佳';
      tip.classList.add('bad');
    }
    this.feedbackTimer = setTimeout(() => {
      this.el.shotMeter.classList.add('hidden');
    }, 900);
  }

  setCharge(active, value) {
    if (!active) {
      if (!this.feedbackTimer) this.el.shotMeter.classList.add('hidden');
      return;
    }
    clearTimeout(this.feedbackTimer);
    this.feedbackTimer = null;
    this.el.shotMeter.classList.remove('hidden');
    const pct = Math.min(100, Math.max(0, value * 100));
    this.el.meterFill.style.width = `${pct}%`;
    const tip = this.el.meterTip;
    tip.classList.remove('perfect', 'bad');
    if (value >= 0.62 && value <= 0.79) {
      tip.textContent = '现在松开！PERFECT';
      tip.classList.add('perfect');
    } else if (value < 0.62) {
      tip.textContent = '继续蓄力…';
    } else if (value <= 0.9) {
      tip.textContent = '稍晚了一点';
    } else {
      tip.textContent = '太晚了！快松手';
      tip.classList.add('bad');
    }
  }

  hideShotMeter() {
    clearTimeout(this.feedbackTimer);
    this.feedbackTimer = null;
    this.el.shotMeter.classList.add('hidden');
  }

  drawMinimap(game) {
    const canvas = this.el.minimap;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;
    const padX = 14;
    const padY = 10;
    const courtW = W - padX * 2;
    const courtH = H - padY * 2;
    // world -> minimap (court 28.65 x 15.24)
    const sx = courtW / 28.65;
    const sz = courtH / 15.24;
    const px = (x) => padX + (x + 14.325) * sx;
    const pz = (z) => padY + (z + 7.62) * sz;
    ctx.clearRect(0, 0, W, H);
    // court
    ctx.fillStyle = 'rgba(18, 32, 52, 0.88)';
    ctx.fillRect(padX, padY, courtW, courtH);
    ctx.strokeStyle = 'rgba(160, 200, 255, 0.5)';
    ctx.lineWidth = 1;
    ctx.strokeRect(padX, padY, courtW, courtH);
    ctx.strokeStyle = 'rgba(160, 200, 255, 0.22)';
    ctx.beginPath();
    ctx.moveTo(px(0), pz(-7.62));
    ctx.lineTo(px(0), pz(7.62));
    ctx.stroke();
    ctx.strokeRect(px(8.535), pz(-2.44), px(14.325) - px(8.535), pz(2.44) - pz(-2.44));
    ctx.strokeRect(px(-14.325), pz(-2.44), px(-8.535) - px(-14.325), pz(2.44) - pz(-2.44));
    // center circle
    ctx.beginPath();
    ctx.arc(px(0), pz(0), 1.8 * sx, 0, Math.PI * 2);
    ctx.stroke();
    // hoops
    for (const sgn of [-1, 1]) {
      ctx.strokeStyle = sgn > 0 ? 'rgba(246,196,83,0.9)' : 'rgba(49,215,232,0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px(sgn * 12.75), pz(0), 2.2, 0, Math.PI * 2);
      ctx.stroke();
    }
    // players
    for (const p of game.allPlayers) {
      const x = px(p.pos.x);
      const z = pz(p.pos.z);
      ctx.beginPath();
      ctx.arc(x, z, p === game.controlled ? 4.4 : 3.1, 0, Math.PI * 2);
      ctx.fillStyle =
        p.team.id === 'home'
          ? p === game.controlled
            ? '#f6c453'
            : '#e5243b'
          : '#31d7e8';
      ctx.fill();
      if (p === game.controlled) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
    // ball
    ctx.beginPath();
    ctx.arc(px(game.ball.pos.x), pz(game.ball.pos.z), 2.1, 0, Math.PI * 2);
    ctx.fillStyle = '#ff9e4a';
    ctx.fill();
  }

  setWarning(text) {
    if (text === this.warningText) return;
    this.warningText = text;
    const el = this.el.warning;
    if (text) {
      el.textContent = text;
      el.classList.add('show');
    } else {
      el.classList.remove('show');
    }
  }

  // -------------------------------------------------------------------------
  updateHUD(game) {
    if (!game) return;
    const last = this.last;
    const home = game.teams.home;
    const away = game.teams.away;
    const set = (key, el, value) => {
      if (last[key] !== value) {
        last[key] = value;
        el.textContent = value;
      }
    };
    set('hs', this.el.homeScore, String(home.score));
    set('as', this.el.awayScore, String(away.score));
    set('hf', this.el.homeFouls, `团队犯规 ${home.fouls}`);
    set('af', this.el.awayFouls, `团队犯规 ${away.fouls}`);
    set('abbrH', this.el.homeAbbr, home.abbr);
    set('abbrA', this.el.awayAbbr, away.abbr);
    set('nameH', this.el.homeName, home.name);
    set('nameA', this.el.awayName, away.name);
    set('period', this.el.period, game.periodLabel);
    const clock = game.clock <= 59.95 ? formatClockTenths(game.clock) : formatClock(game.clock);
    set('clock', this.el.clock, clock);
    const sc = Math.max(0, Math.ceil(game.shotClock));
    set('sc', this.el.shotClockNum, String(sc));
    this.el.shotClock.classList.toggle('warning', sc <= 5 || game.shotClock < 5);
    const userHasBall = game.possession === 'home';
    const badge = userHasBall ? '进攻' : '防守';
    if (last.badge !== badge) {
      last.badge = badge;
      this.el.possessionBadge.textContent = badge;
      this.el.possessionBadge.classList.toggle('show', true);
    }
    this.el.possessionBadge.style.borderColor = userHasBall
      ? 'rgba(246,196,83,0.35)'
      : 'rgba(49,215,232,0.35)';
    this.el.possessionBadge.style.color = userHasBall ? '#f6c453' : '#31d7e8';

    const defending = game.possession === 'away';
    if (last.defending !== defending) {
      last.defending = defending;
      if (this.el.touchShoot) this.el.touchShoot.textContent = defending ? '盖帽' : '投篮';
      if (this.el.touchPass) this.el.touchPass.textContent = defending ? '换防' : '传球';
      if (this.el.touchSteal) this.el.touchSteal.textContent = defending ? '抢断' : '技巧';
      if (this.el.touchBlock) this.el.touchBlock.classList.toggle('hidden', !defending);
      if (this.el.minimapPos) this.el.minimapPos.textContent = defending ? 'DEFENSE' : 'OFFENSE';
    }
    this.drawMinimap(game);

    const p = game.controlled;
    if (p) {
      set('pcNum', this.el.pcNumber, String(p.number));
      set('pcName', this.el.pcName, p.name);
      set('pcRole', this.el.pcRole, p.role);
      set('pcPts', this.el.pcPoints, `${p.stats.points} 分`);
      set('pcAst', this.el.pcAssists, `${p.stats.assists} 助攻`);
      set('pcReb', this.el.pcRebounds, `${p.stats.rebounds} 篮板`);
      this.el.pcStamina.style.width = `${Math.round(p.stamina * 100)}%`;
    }
    this.el.actionHints.style.opacity = game.state === 'live' ? '0.8' : '0.3';

    // warning (3 second countdown etc.)
    this.setWarning(game.uiWarning || '');
  }
}
