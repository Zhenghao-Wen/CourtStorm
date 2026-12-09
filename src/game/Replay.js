// ---------------------------------------------------------------------------
// Instant replay / highlight playback.
//
// While live play runs we continuously store lightweight snapshots (root
// transforms + every joint rotation + ball position). Scoring moments capture
// the trailing ring buffer and play it back with a cinematic camera, slow
// motion for buzzer beaters, and a skip control.
// ---------------------------------------------------------------------------
import * as THREE from 'three';
import { clamp, lerp, wrapAngle } from '../utils/math.js';

const RATE = 30;
const MAX_FRAMES = 240; // ~8 seconds

export class ReplaySystem {
  constructor(game) {
    this.game = game;
    this.frames = [];
    this.acc = 0;
    this.jointKeys = Object.keys(game.allPlayers[0].j);
    this.recording = true;
    this.active = false;
    this.clip = null;
    this.elapsed = 0;
    this.duration = 0;
    this._onDone = null;
    this.highlights = [];
  }

  reset() {
    this.frames.length = 0;
    this.acc = 0;
    this.active = false;
    this.clip = null;
    this.elapsed = 0;
    this.recording = true;
    this.highlights.length = 0;
  }

  snapshot() {
    const ball = this.game.ball;
    const players = [];
    for (const p of this.game.allPlayers) {
      const row = [
        p.pos.x,
        p.pos.z,
        p.body.position.y,
        p.facing,
      ];
      for (const key of this.jointKeys) {
        const r = p.j[key].rotation;
        row.push(r.x, r.y, r.z);
      }
      players.push(row);
    }
    return { ball: [ball.pos.x, ball.pos.y, ball.pos.z], players };
  }

  record(dt) {
    if (!this.recording || this.active) return;
    this.acc += dt;
    if (this.acc < 1 / RATE) return;
    this.acc = 0;
    this.frames.push(this.snapshot());
    if (this.frames.length > MAX_FRAMES) this.frames.shift();
  }

  capture(meta = {}) {
    // Add one final frame at the exact scoring moment, then decide how much
    // build-up to keep.
    const final = this.snapshot();
    const frames = this.frames.slice();
    frames.push(final);
    const keep = meta.buzzer ? 84 : 108; // 2.8s / 3.6s @30Hz
    const trimmed = frames.slice(-keep);
    const clip = {
      ...meta,
      frames: trimmed,
      focus: meta.focus ?? { x: this.game.ball.pos.x, z: this.game.ball.pos.z },
      sign: meta.sign ?? (this.game.ball.pos.x >= 0 ? 1 : -1),
    };
    if (meta.highlight) {
      this.highlights.push(clip);
      if (this.highlights.length > 5) this.highlights.shift();
    }
    return clip;
  }

  start(clip, onDone) {
    if (!clip || !clip.frames.length) return false;
    this.active = true;
    this.recording = false;
    this.clip = clip;
    this.elapsed = 0;
    this.speed = clip.speed ?? 0.85;
    this.duration = clip.frames.length / RATE / this.speed;
    this._onDone = onDone;
    this.game.state = 'replay';
    this.game.ui?.showReplay(clip.label || (clip.buzzer ? '压哨镜头' : '高光回放'), !!clip.buzzer);
    this.game.app?.arena?.setExcitement(0.6);
    this.game.app?.cameraRig?.setMode('replay');
    this.game.app?.cameraRig?.setReplay(clip);
    this.applyAt(0);
    return true;
  }

  update(dt) {
    if (!this.active) return;
    this.elapsed += dt;
    const t = this.elapsed * this.speed * RATE;
    const total = this.clip.frames.length - 1;
    if (t >= total) {
      this.applyAt(total);
      this.finish();
      return;
    }
    this.applyAt(t);
    this.game.ui?.updateReplayProgress(t / Math.max(1, total));
  }

  applyAt(t) {
    const clip = this.clip;
    const i0 = Math.floor(t);
    const i1 = Math.min(clip.frames.length - 1, i0 + 1);
    const a = t - i0;
    const f0 = clip.frames[i0];
    const f1 = clip.frames[i1];
    if (!f0 || !f1) return;
    const ball = this.game.ball;
    ball.pos.set(
      lerp(f0.ball[0], f1.ball[0], a),
      lerp(f0.ball[1], f1.ball[1], a),
      lerp(f0.ball[2], f1.ball[2], a)
    );
    ball.mesh.position.copy(ball.pos);
    ball.mesh.visible = true;
    ball.shadow.visible = true;
    ball.shadow.position.set(ball.pos.x, 0.012, ball.pos.z);
    ball.trailLine.visible = false;

    for (let pi = 0; pi < this.game.allPlayers.length; pi++) {
      const p = this.game.allPlayers[pi];
      const r0 = f0.players[pi];
      const r1 = f1.players[pi];
      if (!r0 || !r1) continue;
      p.pos.x = lerp(r0[0], r1[0], a);
      p.pos.z = lerp(r0[1], r1[1], a);
      const bodyY = lerp(r0[2], r1[2], a);
      p.body.position.y = bodyY;
      p.facing = r0[3] + wrapAngle(r1[3] - r0[3]) * a;
      p.root.position.set(p.pos.x, 0, p.pos.z);
      p.root.rotation.y = p.facing;
      let k = 4;
      for (const key of this.jointKeys) {
        const j = p.j[key].rotation;
        j.x = lerp(r0[k], r1[k], a);
        j.y = lerp(r0[k + 1], r1[k + 1], a);
        j.z = lerp(r0[k + 2], r1[k + 2], a);
        k += 3;
      }
      p.root.updateWorldMatrix(true, true);
      p.shadow.position.set(p.pos.x, 0.011, p.pos.z);
      p.marker.visible = false;
      p.tag.visible = false;
      p.chevron.visible = false;
    }
  }

  skip() {
    if (!this.active) return;
    this.finish();
  }

  finish() {
    if (!this.active) return;
    this.active = false;
    this.recording = true;
    const done = this._onDone;
    this._onDone = null;
    this.game.ui?.hideReplay();
    this.game.app?.cameraRig?.setMode(this.game.settings.camera === 'high' ? 'high' : 'third');
    this.game.app?.cameraRig?.clearReplay();
    if (done) done();
  }

  dispose() {
    this.frames.length = 0;
    this.highlights.length = 0;
  }
}
