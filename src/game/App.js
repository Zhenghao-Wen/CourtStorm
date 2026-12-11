// Application shell: renderer, scene, lighting, post processing, game loop,
// menu/attract mode and settings persistence.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { TextureFactory } from '../world/Textures.js';
import { Court } from '../world/Court.js';
import { Arena } from '../world/Arena.js';
import { UI } from '../ui/UI.js';
import { Input } from './Input.js';
import { CameraRig } from './CameraRig.js';
import { AudioEngine } from './Audio.js';
import { Game } from './Game.js';
import { SETTINGS_DEFAULT, SAVE_KEY } from './constants.js';
import { clamp } from '../utils/math.js';

const VignetteShader = {
  uniforms: {
    tDiffuse: { value: null },
    time: { value: 0 },
    resolution: { value: new THREE.Vector2(1, 1) },
    intensity: { value: 1.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float time;
    uniform vec2 resolution;
    uniform float intensity;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    void main() {
      vec2 uv = vUv;
      vec2 dir = uv - 0.5;
      float d = length(dir);
      // subtle chromatic aberration toward the edges
      float ca = 0.0012 * d * d * intensity;
      vec3 col;
      col.r = texture2D(tDiffuse, uv + dir * ca).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - dir * ca).b;
      // vignette
      float vig = smoothstep(0.95, 0.28, d);
      col *= mix(0.72, 1.0, vig);
      // film grain
      float g = hash(uv * resolution + fract(time) * 100.0) - 0.5;
      col += g * 0.022 * intensity;
      // tiny lift for blacks
      col += vec3(0.004, 0.006, 0.012);
      col = (col - 0.5) * 1.045 + 0.5;
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(lum), col, 1.06);
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }
  `,
};

export class App {
  constructor() {
    this.settings = this.loadSettings();
    this.paused = false;
    this.attract = true;
    this.lastHudUpdate = 0;
    this.game = null;
    this.challengeType = null;
    this.ready = false;
    this.debug = new URLSearchParams(location.search).has('debug');
    this.fpsSamples = [];
    this.frameCount = 0;
    this.renderScale = 1;
    this.perfAcc = 0;
    this.perfFrames = 0;
    this.adaptTimer = 0;
  }

  loadSettings() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const merged = { ...SETTINGS_DEFAULT, ...parsed };
        if (!['third', 'high'].includes(merged.camera)) merged.camera = 'third';
        if (!['low', 'medium', 'high'].includes(merged.quality)) merged.quality = 'medium';
        if (!['auto', 'touch', 'keyboard'].includes(merged.inputMode)) merged.inputMode = 'auto';
        return merged;
      }
    } catch {
      /* ignore */
    }
    const defaults = { ...SETTINGS_DEFAULT };
    if (window.matchMedia?.('(pointer: coarse)').matches) defaults.quality = 'medium';
    return defaults;
  }

  saveSettings() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(this.settings));
    } catch {
      /* ignore */
    }
  }

  async init() {
    const canvas = document.getElementById('scene');
    this.canvas = canvas;
    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: false,
        stencil: false,
        powerPreference: 'high-performance',
      });
    } catch (err) {
      this.showFatal(err?.message || 'WebGL 初始化失败');
      throw err;
    }
    if (!this.renderer.capabilities.isWebGL2) {
      // WebGL1 still works via three, but warn the user quietly in the console.
      console.warn('WebGL2 not available; using compatibility path.');
    }

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.94;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.applyPixelRatio();

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x04070d);
    this.scene.fog = new THREE.FogExp2(0x04070d, 0.0075);

    this.camera = new THREE.PerspectiveCamera(
      48,
      window.innerWidth / window.innerHeight,
      0.1,
      150
    );
    this.camera.position.set(16.1, 19.5, 13.5);

    this.setupEnvironment();
    this.setupLights();

    this.ui = new UI(this);
    this.ui.setLoadingProgress(0.08, '正在生成球场地板…');
    await this.nextFrame();

    this.factory = new TextureFactory(this.renderer);
    this.court = new Court(this.scene, this.factory);
    this.ui.setLoadingProgress(0.38, '正在搭建看台与灯光…');
    await this.nextFrame();

    this.arena = new Arena(this.scene, this.factory);
    this.ui.setLoadingProgress(0.72, '正在召集球员…');
    await this.nextFrame();

    this.audio = new AudioEngine();
    this.input = new Input(canvas);
    this.cameraRig = new CameraRig(this.camera);
    this.bindInput();

    this.setupComposer();
    this.applyWorldSettings();
    this.createAttractGame();

    this.ui.setLoadingProgress(1, '准备跳球…');
    await this.nextFrame();
    setTimeout(() => this.ui.hideLoading(), 250);

    window.addEventListener('resize', () => this.onResize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && !this.attract && this.game && this.game.state !== 'gameover') {
        if (!this.paused) this.togglePause(true);
      }
    });
    window.addEventListener('pointerdown', () => this.audio.init(), { once: true });

    this.clock = new THREE.Clock();
    this.running = true;
    window.__COURTSTORM__ = this;
    this.exposeDebugApi();
    this.startLoop();
    this.handleQuery();

    // First render, then announce readiness.
    this.render();
    requestAnimationFrame(() => {
      window.__READY__ = true;
      this.ui.hideLoading();
    });
  }

  nextFrame() {
    return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
  }

  setupEnvironment() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new RoomEnvironment();
    this.environmentRT = pmrem.fromScene(envScene, 0.045);
    this.scene.environment = this.environmentRT.texture;
    this.scene.environmentIntensity = 0.36;
    pmrem.dispose();
  }

  setupLights() {
    const hemi = new THREE.HemisphereLight(0x9fc2ff, 0x24160b, 0.5);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff2dc, 1.95);
    key.position.set(9, 24, 12);
    key.target.position.set(0, 0, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -19;
    key.shadow.camera.right = 19;
    key.shadow.camera.top = 13;
    key.shadow.camera.bottom = -13;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 60;
    key.shadow.bias = -0.00035;
    key.shadow.normalBias = 0.03;
    key.shadow.radius = 3;
    this.scene.add(key, key.target);
    this.keyLight = key;

    const fill = new THREE.DirectionalLight(0x6fa8ff, 0.42);
    fill.position.set(-14, 14, -8);
    fill.target.position.set(0, 0, 0);
    this.scene.add(fill, fill.target);

    // cool back/rim light separates the players from the dark bowl
    const rim = new THREE.DirectionalLight(0x5fa8ff, 0.24);
    rim.position.set(-8, 10, -18);
    rim.target.position.set(0, 1.2, 0);
    this.scene.add(rim, rim.target);

    // overhead arena banks
    const spotColor = 0xdfefff;
    const spots = [
      [-11, 22, -8, 0xdfefff, 170],
      [11, 22, -8, 0xdfefff, 170],
      [-11, 22, 8, 0xffe8cf, 140],
      [11, 22, 8, 0xffe8cf, 140],
    ];
    this.spotLights = [];
    for (const [x, y, z, color, intensity] of spots) {
      const s = new THREE.SpotLight(color, intensity, 42, 0.62, 0.65, 1.6);
      s.position.set(x, y, z);
      s.target.position.set(x * 0.28, 0, z * 0.28);
      s.castShadow = false;
      this.scene.add(s, s.target);
      this.spotLights.push(s);
    }

    this.ambient = new THREE.AmbientLight(0x304a6e, 0.22);
    this.scene.add(this.ambient);
  }

  setupComposer() {
    if (this.composer) {
      this.composer.dispose?.();
      this.composer = null;
    }
    const q = this.settings.quality;
    if (q === 'low') {
      this.composer = null;
      return;
    }
    const composer = new EffectComposer(this.renderer);
    const renderPass = new RenderPass(this.scene, this.camera);
    composer.addPass(renderPass);
    this.bloomPass = null;
    if (q === 'high') {
      const bloom = new UnrealBloomPass(
        new THREE.Vector2(window.innerWidth, window.innerHeight),
        0.11,
        0.28,
        1.02
      );
      composer.addPass(bloom);
      this.bloomPass = bloom;
    }
    const output = new OutputPass();
    composer.addPass(output);
    const finalPass = new ShaderPass(VignetteShader);
    finalPass.uniforms.resolution.value.set(window.innerWidth, window.innerHeight);
    finalPass.uniforms.intensity.value = q === 'high' ? 1 : 0.75;
    composer.addPass(finalPass);
    if (q === 'high' && this.renderer.capabilities.isWebGL2) {
      composer.renderTarget1.samples = 4;
      composer.renderTarget2.samples = 4;
    }
    this.composer = composer;
    this.finalPass = finalPass;
  }

  applyPixelRatio() {
    const q = this.settings.quality;
    const dpr = window.devicePixelRatio || 1;
    const base = q === 'high' ? Math.min(dpr, 1.75) : q === 'medium' ? Math.min(dpr, 1.4) : 1;
    const target = base * (q === 'low' ? 1 : this.renderScale);
    this.renderer.setPixelRatio(target);
    this.composer?.setPixelRatio?.(target);
    this.lastPixelRatio = target;
  }

  applyWorldSettings() {
    this.renderScale = 1;
    this.perfAcc = 0;
    this.perfFrames = 0;
    if (this.scene) {
      this.scene.environmentIntensity =
        this.settings.quality === 'high' ? 0.42 : this.settings.quality === 'medium' ? 0.34 : 0.26;
    }
    this.applyPixelRatio();
    if (this.keyLight) {
      const size = this.settings.quality === 'high' ? 2048 : this.settings.quality === 'medium' ? 2048 : 1024;
      if (this.keyLight.shadow.mapSize.x !== size) {
        this.keyLight.shadow.mapSize.set(size, size);
        this.keyLight.shadow.map?.dispose();
        this.keyLight.shadow.map = null;
      }
    }
    this.setupComposer();
    if (this.audio) {
      this.audio.setSoundEnabled(this.settings.sound);
      this.audio.setMusicEnabled(this.settings.music && this.settings.sound);
    }
    if (this.cameraRig) {
      this.cameraRig.setMode(this.attract ? 'intro' : this.settings.camera === 'high' ? 'high' : 'third');
    }
    if (this.ui) {
      this.ui.setTouchVisible(this.shouldShowTouch());
      this.ui.syncSettings();
    }
    this.onResize();
  }

  shouldShowTouch() {
    const params = new URLSearchParams(location.search);
    if (params.has('touch')) return true;
    if (params.has('notouch')) return false;
    if (params.get('input') === 'touch') return true;
    if (params.get('input') === 'keyboard') return false;
    if (this.settings.inputMode === 'touch') return true;
    if (this.settings.inputMode === 'keyboard') return false;
    return (navigator.maxTouchPoints || 0) > 0 && window.innerWidth < 1200;
  }

  setSetting(key, value) {
    this.settings[key] = value;
    this.saveSettings();
    if (key === 'camera' && this.cameraRig) {
      this.cameraRig.setMode(value === 'high' ? 'high' : 'third');
    }
    if (key === 'inputMode') {
      this.ui.setTouchVisible(this.shouldShowTouch() && !this.attract);
      this.ui.toast('操作方式：' + (value === 'touch' ? '触屏摇杆 + 按钮' : value === 'keyboard' ? '键盘' : '自动识别'), 'info');
    }
    if (key === 'sound') {
      if (value) this.audio.init();
      this.audio.setSoundEnabled(value);
      this.audio.setMusicEnabled(value && this.settings.music);
    }
    if (key === 'replays' && !value) {
      this.game?.replay?.skip?.();
    }
    if (key === 'quality') this.applyWorldSettings();
    if (key === 'kitHome' || key === 'kitAway' || key === 'shoeTone') {
      this.game?.applyKitSettings?.();
    }
    if (key === 'music') this.audio.setMusicEnabled(value && this.settings.sound);
    this.ui.syncSettings();
  }

  bindInput() {
    this.input.on('pause', () => {
      if (this.attract) return;
      this.togglePause();
    });
    this.input.on('camera', () => {
      const order = ['third', 'high'];
      const idx = Math.max(0, order.indexOf(this.settings.camera));
      const next = order[(idx + 1) % order.length];
      this.setSetting('camera', next);
      this.ui.toast(`视角：${next === 'third' ? '第三人称跟随' : '高空俯视'}`, 'info');
    });
    this.input.on('mute', () => {
      this.setSetting('sound', !this.settings.sound);
      this.ui.toast(this.settings.sound ? '声音开启' : '已静音', 'info');
    });
  }

  createAttractGame() {
    this.arena?.stopHalftimeShow?.();
    if (this.game) this.game.dispose();
    this.game = new Game(this, {
      settings: this.settings,
      seed: 20260214,
      attract: true,
    });
    this.game.setupAttract();
    this.attract = true;
    this.arena.jumboGroup.visible = true;
    this.cameraRig.setMode('intro');
    this.ui.hideChallengeHud();
    this.ui.hideChallengeEnd();
    this.ui.showMenu();
    this.ui.hideHUD();
    this.ui.setTouchVisible(false);
    this.paused = false;
  }

  startGame() {
    this.arena?.stopHalftimeShow?.();
    if (this.game) this.game.dispose();
    this.audio.init();
    this.attract = false;
    this.paused = false;
    this.challengeType = null;
    const seed = (Date.now() ^ 0x9e3779b9) >>> 0;
    this.game = new Game(this, { settings: this.settings, seed });
    this.game.start();
    this.arena.jumboGroup.visible = false;
    this.ui.hideMenu();
    this.ui.hideChallengeEnd();
    this.ui.hideChallengeHud();
    this.ui.showHUD();
    this.ui.hidePause();
    this.ui.hideBreak();
    this.ui.hideEnd();
    this.ui.hideReplay();
    this.ui.setTouchVisible(this.shouldShowTouch());
    this.cameraRig.setMode(this.settings.camera);
    this.cameraRig.focus.set(0, 0, 0);
    this.ui.last = {};
  }

  startChallenge(type) {
    if (!['three', 'dunk', 'one'].includes(type)) return;
    this.arena?.stopHalftimeShow?.();
    if (this.game) this.game.dispose();
    this.audio.init();
    this.attract = false;
    this.paused = false;
    this.challengeType = type;
    const seed = (Date.now() ^ 0x9e3779b9) >>> 0;
    this.game = new Game(this, { settings: this.settings, seed });
    this.game.startChallenge(type);
    this.arena.jumboGroup.visible = true;
    this.ui.hideMenu();
    this.ui.hideHUD();
    this.ui.hidePause();
    this.ui.hideBreak();
    this.ui.hideEnd();
    this.ui.hideReplay();
    this.ui.hideChallengeEnd();
    this.ui.showChallengeHud(this.game.challengeMode.snapshot());
    this.ui.setTouchVisible(this.shouldShowTouch());
    this.cameraRig.setMode('third');
    this.cameraRig.focus.set(0, 0, 0);
    this.ui.last = {};
  }

  quitToMenu() {
    this.audio.uiClick();
    this.createAttractGame();
  }

  togglePause(force) {
    if (this.attract || !this.game) return;
    if (this.game.challengeMode) return;
    if (['gameover', 'quarterBreak', 'replay'].includes(this.game.state)) return;
    const next = force === undefined ? !this.paused : force;
    if (next === this.paused) return;
    this.paused = next;
    if (this.game) this.game.paused = next;
    if (next) {
      this.ui.showPause(this.game);
      this.ui.fadeHUD(true);
    } else {
      this.ui.hidePause();
      this.ui.fadeHUD(false);
      this.audio.resume();
    }
  }

  handleQuery() {
    const p = new URLSearchParams(location.search);
    if (p.get('quality') && ['low', 'medium', 'high'].includes(p.get('quality'))) {
      this.settings.quality = p.get('quality');
      this.ui.syncSettings();
      this.applyWorldSettings();
    }
    if (p.get('quarter')) {
      const m = Number(p.get('quarter'));
      if ([2, 4, 6, 12].includes(m)) this.settings.quarterMinutes = m;
    }
    if (p.get('difficulty') && ['rookie', 'pro', 'allstar'].includes(p.get('difficulty'))) {
      this.settings.difficulty = p.get('difficulty');
    }
    if (p.get('camera') && ['third', 'high'].includes(p.get('camera'))) {
      this.settings.camera = p.get('camera');
      this.ui.syncSettings();
      if (!this.attract) this.cameraRig.setMode(this.settings.camera);
    }
    if (p.get('input') && ['auto', 'touch', 'keyboard'].includes(p.get('input'))) {
      this.settings.inputMode = p.get('input');
      this.ui.syncSettings();
      this.ui.setTouchVisible(this.shouldShowTouch() && !this.attract);
    }
    if (p.has('autostart')) {
      this.startGame();
    }
    if (p.has('debug')) this.ui.toast('DEBUG MODE', 'info');
  }

  onResize() {
    if (!this.renderer) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.composer?.setSize(w, h);
    this.bloomPass?.setSize(w, h);
    if (this.finalPass) this.finalPass.uniforms.resolution.value.set(w, h);
    this.ui?.setTouchVisible(this.shouldShowTouch() && !this.attract);
    this.applyPixelRatio();
  }

  startLoop() {
    const loop = () => {
      if (!this.running) return;
      requestAnimationFrame(loop);
      this.tick();
    };
    requestAnimationFrame(loop);
  }

  tick() {
    const dt = clamp(this.clock.getDelta(), 0.0001, 0.05);
    this.frameCount++;
    this.input.update(dt);
    this.updateAdaptiveResolution(dt);

    if (this.game) {
      if (!this.paused && !this.attract) {
        this.game.update(dt);
      } else if (this.attract) {
        this.game.updateAttract(dt);
      }
    }

    this.court?.update(dt, this.game);
    const state = this.game?.hudState ?? null;
    this.arena?.update(dt, state, this.game?.arenaMessage);
    this.cameraRig.update(dt, this.game);

    // UI at ~12Hz
    this.lastHudUpdate += dt;
    if (this.lastHudUpdate > 0.08) {
      this.lastHudUpdate = 0;
      if (this.game?.challengeMode) {
        if (this.game.state === 'challenge') {
          this.ui.updateChallengeHud(this.game.challengeMode.snapshot());
        }
      } else if (!this.attract && this.game) {
        this.ui.updateHUD(this.game);
      }
    }

    if (this.finalPass) this.finalPass.uniforms.time.value = this.frameCount * 0.016;
    this.render();
    this.input.endFrame();
  }

  updateAdaptiveResolution(dt) {
    if (this.settings.quality === 'low') return;
    this.perfAcc += dt;
    this.perfFrames++;
    this.adaptTimer += dt;
    if (this.adaptTimer < 1.1) return;
    const avg = this.perfAcc / Math.max(1, this.perfFrames);
    this.adaptTimer = 0;
    this.perfAcc = 0;
    this.perfFrames = 0;
    let next = this.renderScale;
    if (avg > 1 / 38 && next > 0.68) next = Math.max(0.68, next - 0.06);
    else if (avg < 1 / 56 && next < 1) next = Math.min(1, next + 0.03);
    if (Math.abs(next - this.renderScale) > 0.001) {
      this.renderScale = next;
      this.applyPixelRatio();
      this.composer?.setSize(window.innerWidth, window.innerHeight);
    }
  }

  render() {
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  showFatal(message) {
    const el = document.getElementById('fatal');
    const msg = document.getElementById('fatal-message');
    if (el) el.classList.remove('hidden');
    if (msg) msg.textContent = message;
    document.getElementById('loading')?.classList.add('hidden');
  }

  // -------------------------------------------------------------------------
  // Test / mod API
  // -------------------------------------------------------------------------
  exposeDebugApi() {
    const app = this;
    window.__CS__ = {
      app,
      get game() {
        return app.game;
      },
      startGame(settings = {}) {
        Object.assign(app.settings, settings);
        app.startGame();
        return !!app.game;
      },
      getState() {
        const g = app.game;
        if (!g) return null;
        return {
          state: g.state,
          quarter: g.quarter,
          clock: g.clock,
          shotClock: g.shotClock,
          homeScore: g.teams.home.score,
          awayScore: g.teams.away.score,
          possession: g.possession,
          controlled: g.controlled?.name ?? null,
          controlledNumber: g.controlled?.number ?? null,
          ballOwner: g.ball?.owner?.name ?? null,
          ballState: g.ball?.state ?? null,
          shots: g.stats.shots,
          made: g.stats.made,
          threeMade: g.stats.threeMade,
          fouls: g.teams.home.fouls,
          players: g.allPlayers.map((p) => ({
            name: p.name,
            team: p.team.id,
            x: +p.pos.x.toFixed(2),
            z: +p.pos.z.toFixed(2),
            points: p.stats.points,
            hasBall: p.hasBall,
          })),
        };
      },
      pause(p = true) {
        app.togglePause(p);
      },
      simulate(seconds = 1) {
        const steps = Math.max(1, Math.round(seconds * 60));
        for (let i = 0; i < steps; i++) {
          app.game.update(1 / 60);
          app.input.endFrame();
        }
        return window.__CS__.getState();
      },
      shoot() {
        app.game.userShoot(1);
      },
      pass() {
        app.game.userPass();
      },
      setTimeScale(v) {
        app.game.timeScale = v;
      },
      autoplay(on = true) {
        app.game.autoplay = on;
        app.game.controlled = on ? null : app.game.teams.home.players[0];
        app.game.updatePlayerFlags();
      },
      teleport(x, z) {
        const g = app.game;
        if (!g.controlled) return;
        g.controlled.setPosition(x, z);
        g.ball.update(0.016, g);
      },
      setHomeBall(x = 6, z = 0) {
        const g = app.game;
        const pg = g.teams.home.players[0];
        g.inboundPassRequired = false;
        g.inbounder = null;
        g.state = 'live';
        g.possession = 'home';
        g.clock = Math.max(g.clock, 60);
        g.shotClock = 24;
        g.pendingInbound = null;
        g.pendingFreeThrows = null;
        g.ball.reset(new THREE.Vector3(x, 1.2, z));
        g.ball.giveTo(pg);
        pg.setPosition(x, z);
        g.setPossession('home', { shotClock: 24 });
        g.setControlled(pg);
        g.frontcourtEstablished = x * 1 > 0.3;
        g.backcourtTimer = g.frontcourtEstablished ? 0 : 8;
        g.updatePlayerFlags();
      },
      advance(seconds = 1) {
        const g = app.game;
        const steps = Math.max(1, Math.round(seconds * 60));
        for (let i = 0; i < steps; i++) {
          g.update(1 / 60);
          app.cameraRig.update(1 / 60, g);
        }
        app.render();
        return window.__CS__.getState();
      },
      drive(x, z, seconds = 1) {
        const g = app.game;
        const old = { x: app.input.move.x, z: app.input.move.z };
        const steps = Math.max(1, Math.round(seconds * 60));
        for (let i = 0; i < steps; i++) {
          app.input.move.x = x;
          app.input.move.z = z;
          g.update(1 / 60);
        }
        app.input.move.x = old.x;
        app.input.move.z = old.z;
        return window.__CS__.getState();
      },
      getEvents() {
        return app.game?.eventLog ?? [];
      },
      hideUI() {
        document.getElementById('hud')?.classList.add('hidden');
        document.getElementById('touch-controls')?.classList.add('hidden');
      },
      showUI() {
        document.getElementById('hud')?.classList.remove('hidden');
      },
      camera(mode) {
        app.cameraRig.setMode(mode);
      },
    };
    window.__COURTSTORM__ = this;
  }
}
