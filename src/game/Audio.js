// All sound is synthesized with the Web Audio API — crowd ambience, sneaker
// squeaks, dribbles, rim clanks, net swishes, whistles, buzzers and a subtle
// arena beat. No audio files are shipped.
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.sfx = null;
    this.crowdGain = null;
    this.musicGain = null;
    this.enabled = true;
    this.musicEnabled = true;
    this.muted = false;
    this.musicTimer = null;
    this.nextNoteTime = 0;
    this.step = 0;
    this._started = false;
    this._lastSqueak = 0;
  }

  init() {
    if (this.ctx) {
      this.resume();
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    try {
      this.ctx = new Ctx();
    } catch {
      return;
    }
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.9;
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 18;
    comp.ratio.value = 8;
    comp.attack.value = 0.003;
    comp.release.value = 0.25;
    this.master.connect(comp).connect(this.ctx.destination);

    this.sfx = this.ctx.createGain();
    this.sfx.gain.value = this.muted ? 0 : 0.9;
    this.sfx.connect(this.master);

    this.crowdGain = this.ctx.createGain();
    this.crowdGain.gain.value = this.muted ? 0 : 0.5;
    this.crowdGain.connect(this.master);

    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = 0;
    this.musicGain.connect(this.master);

    this.startCrowd();
    this.startMusic();
    this.resume();
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) {
      this.master.gain.cancelScheduledValues(this.ctx.currentTime);
      this.master.gain.setTargetAtTime(muted ? 0 : 0.9, this.ctx.currentTime, 0.05);
    }
  }

  setSoundEnabled(on) {
    this.enabled = on;
    if (this.master) {
      this.master.gain.setTargetAtTime(on && !this.muted ? 0.9 : 0, this.ctx.currentTime, 0.05);
    }
  }

  setMusicEnabled(on) {
    this.musicEnabled = on;
    if (this.musicGain) {
      this.musicGain.gain.setTargetAtTime(on ? 0.16 : 0, this.ctx.currentTime, 0.2);
    }
    if (on) this.startMusic();
  }

  // -------------------------------------------------------------------------
  startCrowd() {
    const ctx = this.ctx;
    const len = ctx.sampleRate * 4;
    const buffer = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.02 * white) / 1.02;
        data[i] = last * 3.2 + white * 0.02;
      }
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 520;
    bp.Q.value = 0.6;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 120;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2200;
    const g = ctx.createGain();
    g.gain.value = 0.22;
    // slow breathing of the crowd
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 0.09;
    lfoGain.gain.value = 0.06;
    lfo.connect(lfoGain).connect(g.gain);
    lfo.start();
    src.connect(bp).connect(hp).connect(lp).connect(g).connect(this.crowdGain);
    src.start();
    this.crowdSource = src;
    this.crowdTone = g;
  }

  startMusic() {
    if (!this.ctx || !this.musicEnabled) return;
    if (this.musicTimer) clearInterval(this.musicTimer);
    this.musicGain.gain.setTargetAtTime(0.12, this.ctx.currentTime, 0.2);
    this.nextNoteTime = this.ctx.currentTime + 0.1;
    this.step = 0;
    this.musicTimer = setInterval(() => this.scheduleMusic(), 40);
  }

  scheduleMusic() {
    if (!this.ctx || !this.musicEnabled || this.muted) return;
    const ctx = this.ctx;
    const bpm = 88;
    const stepDur = 60 / bpm / 4;
    while (this.nextNoteTime < ctx.currentTime + 0.2) {
      const t = this.nextNoteTime;
      const s = this.step % 16;
      // kick
      if (s === 0 || s === 6 || s === 8 || s === 11) this.kick(t, 0.5);
      // snare
      if (s === 4 || s === 12) this.snare(t, 0.22);
      // hats
      if (s % 2 === 0) this.hat(t, s % 4 === 0 ? 0.09 : 0.045);
      // bass
      if (s === 0 || s === 3 || s === 8 || s === 10) {
        const notes = [55, 55, 73.4, 98];
        this.bass(t, notes[Math.floor(s / 4) % 4], stepDur * 1.8);
      }
      // sparse synth stab
      if (s === 2 || s === 9) this.stab(t, s === 2 ? 220 : 261.6);
      this.step++;
      this.nextNoteTime += stepDur;
    }
  }

  kick(t, gain = 0.5) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(130, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    o.connect(g).connect(this.musicGain);
    o.start(t);
    o.stop(t + 0.3);
  }

  snare(t, gain = 0.2) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * 0.16);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'highpass';
    bp.frequency.value = 1400;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(bp).connect(g).connect(this.musicGain);
    src.start(t);
  }

  hat(t, gain = 0.05) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * 0.04);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7000;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(hp).connect(g).connect(this.musicGain);
    src.start(t);
  }

  bass(t, freq, dur) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 240;
    o.type = 'sawtooth';
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.14, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(lp).connect(g).connect(this.musicGain);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  stab(t, freq) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.035, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    o.connect(g).connect(this.musicGain);
    o.start(t);
    o.stop(t + 0.4);
  }

  // -------------------------------------------------------------------------
  // SFX
  noiseBurst({ duration = 0.2, gain = 0.2, type = 'highpass', freq = 1000, q = 0.7, when = 0 }) {
    if (!this.ctx || !this.enabled || this.muted) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + when;
    const len = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(f).connect(g).connect(this.sfx);
    src.start(t);
  }

  tone({ freq = 440, type = 'sine', duration = 0.3, gain = 0.15, when = 0, glide = 0 }) {
    if (!this.ctx || !this.enabled || this.muted) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (glide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + glide), t + duration);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    o.connect(g).connect(this.sfx);
    o.start(t);
    o.stop(t + duration + 0.02);
  }

  bounce(strength = 0.5) {
    if (!this.ctx || !this.enabled || this.muted) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(95, t);
    o.frequency.exponentialRampToValueAtTime(52, t + 0.09);
    g.gain.setValueAtTime(0.28 * strength, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    o.connect(g).connect(this.sfx);
    o.start(t);
    o.stop(t + 0.14);
    this.noiseBurst({ duration: 0.06, gain: 0.08 * strength, type: 'bandpass', freq: 900, q: 1 });
  }

  rim() {
    this.tone({ freq: 520, type: 'sine', duration: 0.5, gain: 0.12 });
    this.tone({ freq: 1180, type: 'sine', duration: 0.34, gain: 0.07, when: 0.005 });
    this.tone({ freq: 1700, type: 'triangle', duration: 0.22, gain: 0.035, when: 0.01 });
    this.noiseBurst({ duration: 0.08, gain: 0.06, freq: 2600, type: 'bandpass', q: 2 });
  }

  board() {
    this.tone({ freq: 150, type: 'square', duration: 0.12, gain: 0.08 });
    this.noiseBurst({ duration: 0.09, gain: 0.05, freq: 500, type: 'bandpass' });
  }

  net() {
    this.noiseBurst({ duration: 0.32, gain: 0.16, type: 'bandpass', freq: 2400, q: 0.7 });
    this.noiseBurst({ duration: 0.16, gain: 0.06, type: 'highpass', freq: 4500 });
  }

  swish() {
    this.net();
  }

  catchBall() {
    this.bounce(0.35);
  }

  steal() {
    this.noiseBurst({ duration: 0.12, gain: 0.14, type: 'bandpass', freq: 1800, q: 1.2 });
    this.tone({ freq: 220, type: 'square', duration: 0.06, gain: 0.03 });
  }

  dunk() {
    this.tone({ freq: 60, type: 'sine', duration: 0.5, gain: 0.35, glide: -20 });
    this.rim();
    this.cheer(0.9);
  }

  whistle() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const o2 = ctx.createOscillator();
    o.type = 'square';
    o2.type = 'square';
    o.frequency.value = 2400;
    o2.frequency.value = 2480;
    const lfo = ctx.createOscillator();
    const lfoG = ctx.createGain();
    lfo.frequency.value = 26;
    lfoG.gain.value = 65;
    lfo.connect(lfoG);
    lfoG.connect(o.frequency);
    lfoG.connect(o2.frequency);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.06, t + 0.02);
    g.gain.setValueAtTime(0.06, t + 0.36);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.48);
    o.connect(g);
    o2.connect(g);
    g.connect(this.sfx);
    o.start(t);
    o2.start(t);
    lfo.start(t);
    o.stop(t + 0.5);
    o2.stop(t + 0.5);
    lfo.stop(t + 0.5);
  }

  buzzer() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.value = 110;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + 0.02);
    g.gain.setValueAtTime(0.16, t + 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    o.connect(g).connect(this.sfx);
    o.start(t);
    o.stop(t + 1);
  }

  cheer(strength = 1) {
    if (!this.ctx || !this.enabled || this.muted) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    if (this.crowdGain) {
      const base = 0.5;
      this.crowdGain.gain.cancelScheduledValues(t);
      this.crowdGain.gain.setValueAtTime(this.crowdGain.gain.value, t);
      this.crowdGain.gain.linearRampToValueAtTime(Math.min(1.2, base + strength * 0.5), t + 0.18);
      this.crowdGain.gain.exponentialRampToValueAtTime(base, t + 1.8 + strength);
    }
    this.noiseBurst({ duration: 0.9, gain: 0.08 * strength, type: 'bandpass', freq: 800, q: 0.4 });
    this.noiseBurst({ duration: 0.6, gain: 0.05 * strength, type: 'bandpass', freq: 2000, q: 0.5, when: 0.1 });
  }

  ooh() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(300, t);
    o.frequency.linearRampToValueAtTime(180, t + 0.45);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 700;
    f.Q.value = 1;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.025, t + 0.1);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    o.connect(f).connect(g).connect(this.crowdGain);
    o.start(t);
    o.stop(t + 0.6);
  }

  squeak(force = 1) {
    if (!this.ctx || !this.enabled || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this._lastSqueak < 0.35) return;
    this._lastSqueak = now;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(2100 + Math.random() * 500, now);
    o.frequency.exponentialRampToValueAtTime(2600 + Math.random() * 400, now + 0.06);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.02 * force, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    o.connect(g).connect(this.sfx);
    o.start(now);
    o.stop(now + 0.1);
  }

  paChime() {
    if (!this.ctx || !this.enabled || this.muted) return;
    this.tone({ freq: 880, type: 'triangle', duration: 0.1, gain: 0.035 });
    this.tone({ freq: 1320, type: 'triangle', duration: 0.18, gain: 0.03, when: 0.11 });
  }

  uiClick() {
    this.tone({ freq: 620, type: 'triangle', duration: 0.07, gain: 0.03 });
  }
}
