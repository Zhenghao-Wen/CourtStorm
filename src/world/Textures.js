// ---------------------------------------------------------------------------
// Procedural textures. Everything the game renders is generated at runtime —
// no external art assets, no CDN. This keeps the game fully offline and MIT
// clean while still giving the arena a lot of hand-crafted detail.
// ---------------------------------------------------------------------------
import * as THREE from 'three';
import { COURT, COLORS } from '../game/constants.js';
import { makeRng, rand, clamp } from '../utils/math.js';

export function makeCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

function ctx2d(canvas) {
  return canvas.getContext('2d', { alpha: true });
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export class TextureFactory {
  constructor(renderer) {
    this.renderer = renderer;
    this.maxAniso = Math.min(16, renderer?.capabilities?.getMaxAnisotropy?.() ?? 4);
    this._cache = new Map();
  }

  tex(canvas, { srgb = true, repeat = null, wrap = THREE.ClampToEdgeWrapping, aniso = null } = {}) {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = aniso ?? this.maxAniso;
    if (repeat) {
      t.wrapS = wrap;
      t.wrapT = wrap;
      t.repeat.set(repeat[0], repeat[1]);
    }
    t.needsUpdate = true;
    return t;
  }

  // -------------------------------------------------------------------------
  // Court floor (wood + paint + markings baked into one big texture)
  // -------------------------------------------------------------------------
  createCourt() {
    const apron = COURT.apron;
    const worldW = COURT.length + apron * 2;
    const worldH = COURT.width + apron * 2;
    const W = 4096;
    const H = Math.round((W * worldH) / worldW);
    const PX = W / worldW; // pixels per metre
    const c = makeCanvas(W, H);
    const ctx = ctx2d(c);
    const X = (x) => (x + COURT.halfL + apron) * PX;
    const Y = (z) => (z + COURT.halfW + apron) * PX;
    const L = (m) => m * PX;
    const rng = makeRng(0xc0ffee);

    // --- dark apron / out-of-bounds floor -------------------------------
    const apronGrad = ctx.createLinearGradient(0, 0, 0, H);
    apronGrad.addColorStop(0, '#070b12');
    apronGrad.addColorStop(0.5, '#0b1220');
    apronGrad.addColorStop(1, '#060a11');
    ctx.fillStyle = apronGrad;
    ctx.fillRect(0, 0, W, H);

    // Faint speckle on the apron.
    ctx.save();
    for (let i = 0; i < 26000; i++) {
      const x = rng() * W;
      const y = rng() * H;
      ctx.fillStyle = rng() > 0.5 ? 'rgba(120,150,200,0.045)' : 'rgba(0,0,0,0.12)';
      ctx.fillRect(x, y, 1.2, 1.2);
    }
    ctx.restore();

    // --- hardwood --------------------------------------------------------
    const woodX0 = X(-COURT.halfL);
    const woodY0 = Y(-COURT.halfW);
    const woodW = L(COURT.length);
    const woodH = L(COURT.width);
    ctx.save();
    ctx.beginPath();
    ctx.rect(woodX0, woodY0, woodW, woodH);
    ctx.clip();

    ctx.fillStyle = '#c08d55';
    ctx.fillRect(woodX0, woodY0, woodW, woodH);

    const palette = ['#c99660', '#d3a36d', '#bd8a52', '#d9ac78', '#c4925b', '#cf9c65', '#b9834c'];
    const plankH = L(0.145);
    let row = 0;
    for (let py = woodY0; py < woodY0 + woodH; py += plankH, row++) {
      let px = woodX0 - L(rand(rng, 0, 3.2));
      while (px < woodX0 + woodW) {
        const segW = L(rand(rng, 1.6, 4.4));
        const base = palette[Math.floor(rng() * palette.length)];
        ctx.fillStyle = base;
        ctx.fillRect(px, py, segW + 1, plankH + 1);

        // subtle per-board gradient sheen
        const g = ctx.createLinearGradient(0, py, 0, py + plankH);
        g.addColorStop(0, 'rgba(255,235,200,0.06)');
        g.addColorStop(0.5, 'rgba(255,255,255,0)');
        g.addColorStop(1, 'rgba(60,30,10,0.10)');
        ctx.fillStyle = g;
        ctx.fillRect(px, py, segW + 1, plankH + 1);

        // grain
        const grains = 3 + Math.floor(rng() * 4);
        for (let gi = 0; gi < grains; gi++) {
          const gy = py + rand(rng, 1, plankH - 1);
          ctx.beginPath();
          ctx.moveTo(px, gy);
          const steps = 4;
          for (let s = 1; s <= steps; s++) {
            ctx.lineTo(
              px + (segW * s) / steps,
              gy + Math.sin(s * 1.8 + gi + row) * rand(rng, 0.3, 1.4)
            );
          }
          ctx.strokeStyle = `rgba(80,44,18,${rand(rng, 0.05, 0.12)})`;
          ctx.lineWidth = rand(rng, 0.6, 1.5);
          ctx.stroke();
        }

        // knot
        if (rng() < 0.09) {
          const kx = px + rand(rng, 10, segW - 10);
          const ky = py + plankH * 0.5;
          ctx.beginPath();
          ctx.ellipse(kx, ky, rand(rng, 2, 6), rand(rng, 1, 2.6), rand(rng, 0, 3), 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(70,38,14,0.22)';
          ctx.lineWidth = 1;
          ctx.stroke();
        }

        // seam
        ctx.fillStyle = 'rgba(52,28,10,0.22)';
        ctx.fillRect(px + segW - 1, py, 1.6, plankH);
        px += segW;
      }
      // row seam
      ctx.fillStyle = 'rgba(48,26,10,0.18)';
      ctx.fillRect(woodX0, py + plankH - 1, woodW, 1.4);
    }

    // light reflections / wear
    for (let i = 0; i < 60; i++) {
      const gx = woodX0 + rng() * woodW;
      const gy = woodY0 + rng() * woodH;
      const r = rand(rng, 40, 220);
      const g = ctx.createRadialGradient(gx, gy, 0, gx, gy, r);
      g.addColorStop(0, 'rgba(255,225,180,0.035)');
      g.addColorStop(1, 'rgba(255,225,180,0)');
      ctx.fillStyle = g;
      ctx.fillRect(gx - r, gy - r, r * 2, r * 2);
    }
    ctx.restore();

    // --- painted keys + center circle -----------------------------------
    const paint = (sign) => {
      const x0 = X(sign > 0 ? COURT.ftX : -COURT.halfL);
      const x1 = X(sign > 0 ? COURT.halfL : -COURT.ftX);
      const y0 = Y(-COURT.paintHalfW);
      const y1 = Y(COURT.paintHalfW);
      ctx.fillStyle = '#10233a';
      ctx.globalAlpha = 0.93;
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      ctx.globalAlpha = 1;
      // subtle paint grain
      ctx.save();
      ctx.beginPath();
      ctx.rect(x0, y0, x1 - x0, y1 - y0);
      ctx.clip();
      for (let i = 0; i < 900; i++) {
        ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.018)' : 'rgba(0,0,0,0.05)';
        ctx.fillRect(x0 + rng() * (x1 - x0), y0 + rng() * (y1 - y0), rand(rng, 1, 4), 1);
      }
      ctx.restore();
      // red key border
      ctx.strokeStyle = 'rgba(200,16,46,0.85)';
      ctx.lineWidth = L(0.07);
      ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    };
    paint(1);
    paint(-1);

    // center circle fill
    ctx.beginPath();
    ctx.arc(X(0), Y(0), L(COURT.centerRadius), 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(16,35,58,0.94)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(246,196,83,0.9)';
    ctx.lineWidth = L(0.055);
    ctx.stroke();

    // --- line helpers ----------------------------------------------------
    const lineColor = 'rgba(246,242,232,0.95)';
    const strokePoly = (points, close = true) => {
      ctx.beginPath();
      points.forEach(([x, z], i) => {
        if (i === 0) ctx.moveTo(X(x), Y(z));
        else ctx.lineTo(X(x), Y(z));
      });
      if (close) ctx.closePath();
      ctx.strokeStyle = lineColor;
      ctx.stroke();
    };

    ctx.lineWidth = L(0.055);

    // boundary
    strokePoly([
      [-COURT.halfL, -COURT.halfW],
      [COURT.halfL, -COURT.halfW],
      [COURT.halfL, COURT.halfW],
      [-COURT.halfL, COURT.halfW],
    ]);

    // half-court line
    strokePoly([
      [0, -COURT.halfW],
      [0, COURT.halfW],
    ], false);

    // center circle + inner circle
    ctx.beginPath();
    ctx.arc(X(0), Y(0), L(COURT.centerRadius), 0, Math.PI * 2);
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = L(0.06);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(X(0), Y(0), L(0.62), 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(246,242,232,0.55)';
    ctx.lineWidth = L(0.035);
    ctx.stroke();

    // keys and free-throw circles
    for (const sign of [1, -1]) {
      const nearBaseline = sign * COURT.halfL;
      const ft = sign * COURT.ftX;
      strokePoly([
        [nearBaseline, -COURT.paintHalfW],
        [ft, -COURT.paintHalfW],
        [ft, COURT.paintHalfW],
        [nearBaseline, COURT.paintHalfW],
      ]);

      // free-throw circle
      ctx.beginPath();
      ctx.arc(X(ft), Y(0), L(COURT.ftRadius), 0, Math.PI * 2);
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = L(0.055);
      ctx.stroke();

      // dashed half outside the key
      ctx.save();
      ctx.setLineDash([L(0.22), L(0.18)]);
      ctx.beginPath();
      const t0 = sign > 0 ? Math.PI / 2 : -Math.PI / 2;
      ctx.arc(X(ft), Y(0), L(COURT.ftRadius), t0, t0 + Math.PI);
      ctx.strokeStyle = 'rgba(246,242,232,0.85)';
      ctx.lineWidth = L(0.05);
      ctx.stroke();
      ctx.restore();

      // lane blocks
      for (const zs of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          const bx = sign * (COURT.ftX + 0.35 + i * 1.18);
          const z0 = zs * (COURT.paintHalfW + 0.36);
          ctx.beginPath();
          ctx.moveTo(X(bx), Y(z0));
          ctx.lineTo(X(bx), Y(z0 + zs * 0.22));
          ctx.strokeStyle = lineColor;
          ctx.lineWidth = L(0.055);
          ctx.stroke();
        }
      }

      // restricted-area arc
      ctx.beginPath();
      const restrictedR = L(COURT.restrictedRadius);
      if (sign > 0) ctx.arc(X(sign * COURT.rimX), Y(0), restrictedR, Math.PI / 2, (Math.PI * 3) / 2);
      else ctx.arc(X(sign * COURT.rimX), Y(0), restrictedR, -Math.PI / 2, Math.PI / 2);
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = L(0.05);
      ctx.stroke();

      // three point line
      const delta = Math.asin(clamp(COURT.cornerZ / COURT.threeRadius, -1, 1));
      const base = sign > 0 ? Math.PI : 0;
      ctx.beginPath();
      ctx.arc(X(sign * COURT.rimX), Y(0), L(COURT.threeRadius), base - delta, base + delta);
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = L(0.055);
      ctx.stroke();

      for (const zs of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(X(sign * COURT.cornerArcX), Y(zs * COURT.cornerZ));
        ctx.lineTo(X(nearBaseline), Y(zs * COURT.cornerZ));
        ctx.strokeStyle = lineColor;
        ctx.lineWidth = L(0.055);
        ctx.stroke();
      }

      // baseline coaching box
      const boxX = sign * (COURT.halfL + 0.28);
      ctx.beginPath();
      ctx.moveTo(X(boxX), Y(sign > 0 ? 2.2 : -3.4));
      ctx.lineTo(X(boxX), Y(sign > 0 ? 3.4 : -2.2));
      ctx.strokeStyle = 'rgba(246,242,232,0.4)';
      ctx.lineWidth = L(0.04);
      ctx.stroke();
    }

    // center logo
    ctx.save();
    ctx.translate(X(0), Y(0));
    ctx.strokeStyle = 'rgba(246,196,83,0.92)';
    ctx.lineWidth = L(0.06);
    ctx.beginPath();
    ctx.arc(0, 0, L(1.42), 0, Math.PI * 2);
    ctx.stroke();
    // lightning bolt
    ctx.beginPath();
    ctx.moveTo(-L(0.28), -L(0.55));
    ctx.lineTo(L(0.2), -L(0.1));
    ctx.lineTo(-L(0.02), L(0.02));
    ctx.lineTo(L(0.3), L(0.6));
    ctx.lineTo(-L(0.26), L(0.08));
    ctx.lineTo(L(0.02), -L(0.02));
    ctx.closePath();
    ctx.fillStyle = 'rgba(200,16,46,0.95)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(246,196,83,0.95)';
    ctx.lineWidth = L(0.035);
    ctx.stroke();
    ctx.font = `700 ${L(0.34)}px "Bebas Neue", Impact, sans-serif`;
    ctx.fillStyle = 'rgba(246,242,232,0.85)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('C O U R T S T O R M', 0, L(1.12));
    ctx.restore();

    // --- apron branding --------------------------------------------------
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const apronFont = `${L(0.78)}px "Bebas Neue", Impact, sans-serif`;

    // near and far sideline
    for (const [zText, flip] of [[COURT.halfW + 1.28, 0], [-COURT.halfW - 1.28, 0]]) {
      ctx.font = apronFont;
      ctx.fillStyle = 'rgba(108,130,168,0.36)';
      ctx.fillText('COURTSTORM  ·  风暴中心  ·  COURTSTORM  ·  风暴中心', X(0), Y(zText));
      // red accent slash
      ctx.fillStyle = 'rgba(200,16,46,0.55)';
      ctx.fillRect(X(-2.4), Y(zText + 0.62), L(4.8), L(0.07));
      ctx.fillRect(X(-2.4), Y(zText - 0.62), L(4.8), L(0.07));
    }

    // baselines
    ctx.font = `${L(0.66)}px "Bebas Neue", Impact, sans-serif`;
    for (const sign of [1, -1]) {
      ctx.save();
      ctx.translate(X(sign * (COURT.halfL + 1.25)), Y(0));
      ctx.rotate(sign > 0 ? Math.PI / 2 : -Math.PI / 2);
      ctx.fillStyle = 'rgba(108,130,168,0.34)';
      ctx.fillText('COURTSTORM ARENA', 0, 0);
      ctx.restore();
    }
    ctx.restore();

    // Edge wear / scuffs
    ctx.save();
    for (let i = 0; i < 240; i++) {
      ctx.strokeStyle = `rgba(30,15,5,${rand(rng, 0.02, 0.07)})`;
      ctx.lineWidth = rand(rng, 0.5, 2);
      const x = woodX0 + rng() * woodW;
      const y = woodY0 + rng() * woodH;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + rand(rng, -18, 18), y + rand(rng, -3, 3));
      ctx.stroke();
    }
    ctx.restore();

    const map = this.tex(c, { srgb: true, aniso: this.maxAniso });

    // roughness map (wood is semi-gloss, paint slightly flatter)
    const rw = 1024;
    const rh = Math.round((rw * H) / W);
    const rc = makeCanvas(rw, rh);
    const rctx = ctx2d(rc);
    rctx.fillStyle = '#8d8d8d';
    rctx.fillRect(0, 0, rw, rh);
    const scale = rw / W;
    // wood strip noise
    for (let i = 0; i < 9000; i++) {
      const v = Math.floor(rand(rng, 100, 165));
      rctx.fillStyle = `rgba(${v},${v},${v},0.25)`;
      rctx.fillRect(rng() * rw, rng() * rh, rand(rng, 1, 8), 1);
    }
    // painted keys are a little less glossy
    for (const sign of [1, -1]) {
      const x0 = X(sign > 0 ? COURT.ftX : -COURT.halfL) * scale;
      const x1 = X(sign > 0 ? COURT.halfL : -COURT.ftX) * scale;
      const y0 = Y(-COURT.paintHalfW) * scale;
      const y1 = Y(COURT.paintHalfW) * scale;
      rctx.fillStyle = 'rgba(150,150,150,0.55)';
      rctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    }
    const roughnessMap = this.tex(rc, { srgb: false });

    return { map, roughnessMap, canvas: c };
  }

  createFabricBump() {
    const S = 512;
    const c = makeCanvas(S, S);
    const ctx = ctx2d(c);
    const rng = makeRng(0xfab71c);
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, S, S);
    // fine woven cloth noise + a few diagonal threads
    for (let i = 0; i < 16000; i++) {
      const v = Math.floor(rand(rng, 60, 200));
      ctx.fillStyle = `rgba(${v},${v},${v},0.16)`;
      const x = rng() * S;
      const y = rng() * S;
      ctx.fillRect(x, y, rand(rng, 1, 3), 1);
    }
    for (let y = 0; y < S; y += 4) {
      ctx.fillStyle = 'rgba(255,255,255,0.045)';
      ctx.fillRect(0, y, S, 1);
    }
    return this.tex(c, { srgb: false, repeat: [3, 3], wrap: THREE.RepeatWrapping });
  }

  // -------------------------------------------------------------------------
  // Basketball
  // -------------------------------------------------------------------------
  createBall() {
    const W = 1024;
    const H = 512;
    const c = makeCanvas(W, H);
    const ctx = ctx2d(c);
    const rng = makeRng(0xba11);

    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#b34a17');
    g.addColorStop(0.45, '#de6d24');
    g.addColorStop(1, '#a94113');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // pebbled leather
    for (let i = 0; i < 24000; i++) {
      const x = rng() * W;
      const y = rng() * H;
      const dark = rng() > 0.45;
      ctx.fillStyle = dark ? 'rgba(70,24,6,0.22)' : 'rgba(255,180,110,0.14)';
      ctx.beginPath();
      ctx.arc(x, y, rand(rng, 0.6, 1.8), 0, Math.PI * 2);
      ctx.fill();
    }

    const seam = 'rgba(48,18,6,0.92)';
    ctx.strokeStyle = seam;
    ctx.lineCap = 'round';
    // equator
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(0, H / 2);
    ctx.lineTo(W, H / 2);
    ctx.stroke();
    // two meridians
    for (const x of [W * 0.25, W * 0.75]) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    // curved panels
    ctx.lineWidth = 9;
    for (const off of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(W * 0.0625, H * (off < 0 ? 0.08 : 0.92));
      ctx.bezierCurveTo(W * 0.3, H * (0.24 + 0.5 * (off > 0 ? 0.4 : 0)), W * 0.7, H * (0.24 + 0.5 * (off > 0 ? 0.4 : 0)), W * 0.9375, H * (off < 0 ? 0.08 : 0.92));
      ctx.stroke();
    }
    // brand dot
    ctx.fillStyle = 'rgba(30,10,4,0.6)';
    ctx.font = '700 40px "Bebas Neue", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('CS', W * 0.5, H * 0.34);

    const map = this.tex(c, { srgb: true, aniso: this.maxAniso });

    const bc = makeCanvas(512, 256);
    const bctx = ctx2d(bc);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, 512, 256);
    const brng = makeRng(0x5ea11);
    for (let i = 0; i < 9000; i++) {
      const v = Math.floor(rand(brng, 90, 190));
      bctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
      bctx.fillRect(brng() * 512, brng() * 256, 2, 2);
    }
    bctx.strokeStyle = 'rgba(30,30,30,0.9)';
    bctx.lineWidth = 5;
    bctx.beginPath();
    bctx.moveTo(0, 128);
    bctx.lineTo(512, 128);
    bctx.stroke();
    for (const x of [128, 384]) {
      bctx.beginPath();
      bctx.moveTo(x, 0);
      bctx.lineTo(x, 256);
      bctx.stroke();
    }
    const bumpMap = this.tex(bc, { srgb: false });
    return { map, bumpMap };
  }

  // -------------------------------------------------------------------------
  // Jersey back / chest print
  // -------------------------------------------------------------------------
  createJerseyPrint(number, name, opts = {}) {
    const c = makeCanvas(512, 512);
    const ctx = ctx2d(c);
    const color = opts.color ?? '#ffffff';
    const trim = opts.trim ?? '#f6c453';
    const isBack = opts.back ?? true;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const num = String(number);
    // outline
    ctx.font = `900 ${isBack ? 300 : 250}px "Bebas Neue", "Arial Black", sans-serif`;
    ctx.lineWidth = 18;
    ctx.strokeStyle = trim;
    ctx.strokeText(num, 256, isBack ? 295 : 300);
    ctx.fillStyle = color;
    ctx.fillText(num, 256, isBack ? 295 : 300);

    if (isBack) {
      const lastName = (name || '').toUpperCase();
      ctx.font = `700 ${lastName.length > 8 ? 54 : 64}px "Rajdhani", "Microsoft YaHei", sans-serif`;
      ctx.fillStyle = trim;
      ctx.fillText(lastName, 256, 92);
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(110, 145, 292, 4);
    } else {
      ctx.font = `700 44px "Rajdhani", "Microsoft YaHei", sans-serif`;
      ctx.fillStyle = trim;
      ctx.fillText('STORM', 256, 92);
    }
    return this.tex(c, { srgb: true });
  }

  createTeamLogo(primary = '#c8102e', accent = '#f6c453', letter = 'CS') {
    const S = 512;
    const c = makeCanvas(S, S);
    const ctx = ctx2d(c);
    ctx.translate(S / 2, S / 2);
    ctx.beginPath();
    ctx.arc(0, 0, 236, 0, Math.PI * 2);
    ctx.fillStyle = primary;
    ctx.fill();
    ctx.lineWidth = 22;
    ctx.strokeStyle = accent;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-80, -150);
    ctx.lineTo(70, -20);
    ctx.lineTo(-10, 10);
    ctx.lineTo(90, 150);
    ctx.lineTo(-80, 20);
    ctx.lineTo(5, -8);
    ctx.closePath();
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 0, 150, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 6;
    ctx.stroke();
    return this.tex(c, { srgb: true });
  }

  // -------------------------------------------------------------------------
  // Turn the jersey print into a slightly curved decal material
  // -------------------------------------------------------------------------
  createShadowBlob() {
    const S = 256;
    const c = makeCanvas(S, S);
    const ctx = ctx2d(c);
    const g = ctx.createRadialGradient(S / 2, S / 2, 4, S / 2, S / 2, S / 2);
    g.addColorStop(0, 'rgba(0,0,0,0.55)');
    g.addColorStop(0.42, 'rgba(0,0,0,0.32)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    return this.tex(c, { srgb: true });
  }

  createNumberSprite(number, color = '#f6c453', bg = 'rgba(6,10,18,0.82)') {
    const S = 128;
    const c = makeCanvas(S, S);
    const ctx = ctx2d(c);
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, 52, 0, Math.PI * 2);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.font = '700 56px "Bebas Neue", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(String(number), S / 2, S / 2 + 3);
    return this.tex(c, { srgb: true });
  }

  createFlashSprite() {
    const S = 128;
    const c = makeCanvas(S, S);
    const ctx = ctx2d(c);
    const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.18, 'rgba(255,248,210,0.95)');
    g.addColorStop(0.45, 'rgba(255,220,140,0.35)');
    g.addColorStop(1, 'rgba(255,200,80,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    return this.tex(c, { srgb: true });
  }

  createPassMarker() {
    const S = 128;
    const c = makeCanvas(S, S);
    const ctx = ctx2d(c);
    ctx.strokeStyle = '#f6c453';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, 42, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(S / 2 - 12, S / 2);
    ctx.lineTo(S / 2 + 12, S / 2);
    ctx.moveTo(S / 2, S / 2 - 12);
    ctx.lineTo(S / 2, S / 2 + 12);
    ctx.stroke();
    return this.tex(c, { srgb: true });
  }

  // -------------------------------------------------------------------------
  // LED ribbon + jumbotron (live-updating canvas textures)
  // -------------------------------------------------------------------------
  createRibbonBoard() {
    const W = 2048;
    const H = 128;
    const c = makeCanvas(W, H);
    const ctx = ctx2d(c);
    const texture = this.tex(c, { srgb: true, wrap: THREE.RepeatWrapping });
    texture.repeat.set(1, 1);
    let time = 0;

    const draw = (state, dt = 0) => {
      time += dt;
      ctx.fillStyle = '#04070d';
      ctx.fillRect(0, 0, W, H);

      // dot matrix texture
      ctx.fillStyle = 'rgba(255,255,255,0.035)';
      for (let x = 0; x < W; x += 8) ctx.fillRect(x, 0, 1, H);
      for (let y = 0; y < H; y += 8) ctx.fillRect(0, y, W, 1);

      ctx.textBaseline = 'middle';
      ctx.font = '700 74px "Bebas Neue", sans-serif';
      ctx.fillStyle = state?.accent || '#f6c453';
      const msg = state?.message || 'COURTSTORM ARENA';
      ctx.fillText(msg, 48, H / 2 + 2);

      // right-side arena messaging (keep scores on the HUD, not the LED)
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(143,182,255,0.82)';
      ctx.font = '600 44px "Rajdhani", "Microsoft YaHei", sans-serif';
      const tagline =
        state?.message === 'DEFENSE'
          ? '防 守 · DEFENSE'
          : state?.message === 'BUCKET!'
            ? '风 暴 来 袭 · STORM RUN'
            : 'COURTSTORM  ·  风暴中心  ·  NIGHT GAME';
      ctx.fillText(tagline, W - 48, H / 2 + 2);
      ctx.textAlign = 'left';

      // scrolling accent line
      const off = (time * 180) % (W + 400);
      const grad = ctx.createLinearGradient(off - 400, 0, off, 0);
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.6, 'rgba(200,16,46,0.25)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(off - 400, 0, 400, H);

      texture.needsUpdate = true;
    };
    draw({ message: 'COURTSTORM ARENA' }, 0);
    return { texture, draw, canvas: c };
  }

  createJumbotron() {
    const W = 1024;
    const H = 640;
    const c = makeCanvas(W, H);
    const ctx = ctx2d(c);
    const texture = this.tex(c, { srgb: true });
    let time = 0;

    const draw = (state, dt = 0) => {
      time += dt;
      ctx.fillStyle = '#04070d';
      ctx.fillRect(0, 0, W, H);

      const g = ctx.createRadialGradient(W / 2, H / 2, 20, W / 2, H / 2, W * 0.7);
      g.addColorStop(0, 'rgba(24,44,74,0.9)');
      g.addColorStop(1, 'rgba(3,6,12,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      if (!state) {
        ctx.fillStyle = '#f6c453';
        ctx.font = '700 120px "Bebas Neue", sans-serif';
        ctx.fillText('COURTSTORM', W / 2, H / 2 - 30);
        ctx.fillStyle = '#8fb6ff';
        ctx.font = '600 44px "Rajdhani", sans-serif';
        ctx.fillText('5 V 5  ·  STORM ARENA  ·  NIGHT GAME', W / 2, H / 2 + 70);
        texture.needsUpdate = true;
        return;
      }

      const { home, away, quarter, clock, shotClock, homeFouls, awayFouls, periodLabel } = state;
      ctx.font = '700 46px "Bebas Neue", sans-serif';
      ctx.fillStyle = '#8fb6ff';
      ctx.fillText(`${home?.name ?? 'HOME'}`, W * 0.25, 90);
      ctx.fillText(`${away?.name ?? 'AWAY'}`, W * 0.75, 90);

      ctx.font = '900 210px "Bebas Neue", sans-serif';
      ctx.fillStyle = '#f2f6ff';
      ctx.fillText(String(home?.score ?? 0), W * 0.25, H * 0.43);
      ctx.fillText(String(away?.score ?? 0), W * 0.75, H * 0.43);

      ctx.font = '700 54px "Bebas Neue", sans-serif';
      ctx.fillStyle = '#f6c453';
      ctx.fillText(`${periodLabel ?? 'Q' + quarter}   ${clock}`, W / 2, H * 0.2);
      ctx.font = '700 38px "Bebas Neue", sans-serif';
      ctx.fillStyle = shotClock <= 5 ? '#ff4d3d' : '#7fe3ff';
      ctx.fillText(`SHOT ${shotClock}`, W / 2, H * 0.68);
      ctx.fillStyle = '#5f7192';
      ctx.font = '600 30px "Rajdhani", sans-serif';
      ctx.fillText(`TEAM FOULS  ${homeFouls}  ·  ${awayFouls}`, W / 2, H * 0.84);

      // animated LED strip
      for (let i = 0; i < 46; i++) {
        const x = ((i * 23 + time * 60) % W);
        ctx.fillStyle = i % 2 ? 'rgba(49,215,232,0.5)' : 'rgba(200,16,46,0.5)';
        ctx.fillRect(x, H - 8, 14, 4);
      }
      texture.needsUpdate = true;
    };
    draw(null, 0);
    return { texture, draw, canvas: c };
  }

  createBanner(title = 'CHAMPIONS', year = '2025', accent = '#f6c453') {
    const W = 512;
    const H = 768;
    const c = makeCanvas(W, H);
    const ctx = ctx2d(c);
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#111927');
    g.addColorStop(0.5, '#0b1220');
    g.addColorStop(1, '#05080e');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 5;
    ctx.strokeRect(18, 18, W - 36, H - 36);
    ctx.textAlign = 'center';
    ctx.fillStyle = accent;
    ctx.font = '700 66px "Bebas Neue", sans-serif';
    ctx.fillText('SHANGHAI', W / 2, 150);
    ctx.font = '700 92px "Bebas Neue", sans-serif';
    ctx.fillText(title, W / 2, 250);
    ctx.fillStyle = '#e9f1ff';
    ctx.font = '700 140px "Bebas Neue", sans-serif';
    ctx.fillText(year, W / 2, 430);
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(90, 510);
    ctx.lineTo(W - 90, 510);
    ctx.stroke();
    ctx.fillStyle = '#8db4ff';
    ctx.font = '600 34px "Rajdhani", sans-serif';
    ctx.fillText('COURTSTORM BASKETBALL', W / 2, 580);
    ctx.fillText('STORM ARENA', W / 2, 630);
    return this.tex(c, { srgb: true });
  }

  // A tiny public-address / courtside ad panel.
  createAdBoard(text = 'COURTSTORM', sub = '风暴能量', color = '#31d7e8') {
    const W = 1024;
    const H = 256;
    const c = makeCanvas(W, H);
    const ctx = ctx2d(c);
    ctx.fillStyle = '#05080e';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 4;
    ctx.strokeRect(6, 6, W - 12, H - 12);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.font = '700 120px "Bebas Neue", sans-serif';
    ctx.fillText(text, W / 2, H * 0.44);
    ctx.fillStyle = 'rgba(235,245,255,0.85)';
    ctx.font = '600 42px "Rajdhani", "Microsoft YaHei", sans-serif';
    ctx.fillText(sub, W / 2, H * 0.82);
    return this.tex(c, { srgb: true });
  }

  createScoreboardBack() {
    const W = 512;
    const H = 512;
    const c = makeCanvas(W, H);
    const ctx = ctx2d(c);
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#0d1626');
    g.addColorStop(1, '#04070c');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(246,196,83,0.35)';
    ctx.lineWidth = 6;
    ctx.strokeRect(24, 24, W - 48, H - 48);
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = '700 84px "Bebas Neue", sans-serif';
    ctx.fillText('COURTSTORM', W / 2, 220);
    ctx.fillStyle = 'rgba(200,16,46,0.85)';
    ctx.font = '700 200px "Bebas Neue", sans-serif';
    ctx.fillText('CS', W / 2, 390);
    return this.tex(c, { srgb: true });
  }
}
