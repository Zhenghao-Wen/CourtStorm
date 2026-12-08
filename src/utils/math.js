// Small math helpers used across the game.
export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, v) => (b === a ? 0 : (v - a) / (b - a));
export const smoothstep = (t) => {
  t = clamp(t, 0, 1);
  return t * t * (3 - 2 * t);
};
export const smootherstep = (t) => {
  t = clamp(t, 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
};

// Frame-rate independent exponential damping.
export const damp = (current, target, lambda, dt) =>
  lerp(current, target, 1 - Math.exp(-lambda * dt));

export const dampVec = (out, target, lambda, dt) => {
  const t = 1 - Math.exp(-lambda * dt);
  out.x += (target.x - out.x) * t;
  out.y += (target.y - out.y) * t;
  out.z += (target.z - out.z) * t;
  return out;
};

export const wrapAngle = (a) => {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
};

export const angleDiff = (a, b) => wrapAngle(b - a);

export const dampAngle = (current, target, lambda, dt) =>
  current + angleDiff(current, target) * (1 - Math.exp(-lambda * dt));

export const moveToward = (current, target, maxDelta) => {
  const d = target - current;
  if (Math.abs(d) <= maxDelta) return target;
  return current + Math.sign(d) * maxDelta;
};

export const dist2D = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
export const dist2DSq = (ax, az, bx, bz) => {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
};

// Deterministic seeded RNG (mulberry32). Every game gets one so tests and
// replays are reproducible.
export function makeRng(seed = 0x5eed1234) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const rand = (rng, a = 0, b = 1) => a + (b - a) * rng();
export const randInt = (rng, a, b) => Math.floor(rand(rng, a, b + 1));
export const pick = (rng, arr) => arr[Math.min(arr.length - 1, Math.floor(rng() * arr.length))];
export const chance = (rng, p) => rng() < p;

export const gaussian = (rng) => {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v);
};

export function formatClock(seconds) {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, '0')}`;
}

export function formatClockTenths(seconds) {
  const s = Math.max(0, seconds);
  if (s < 60) {
    const whole = Math.floor(s);
    const tenth = Math.floor((s - whole) * 10);
    return `${whole}.${tenth}`;
  }
  return formatClock(s);
}

// Closest point on a 2D segment, returned as t in [0,1].
export function closestTOnSegment(px, pz, ax, az, bx, bz) {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  if (lenSq < 1e-8) return 0;
  return clamp(((px - ax) * abx + (pz - az) * abz) / lenSq, 0, 1);
}

export function pointSegmentDistance(px, pz, ax, az, bx, bz) {
  const t = closestTOnSegment(px, pz, ax, az, bx, bz);
  return Math.hypot(px - (ax + (bx - ax) * t), pz - (az + (bz - az) * t));
}

// Interpolate a list of keyframes [{t, v}] with smoothstep easing.
export function keyframe(t, keys) {
  if (t <= keys[0].t) return keys[0].v;
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (t <= b.t) {
      const k = smoothstep((t - a.t) / Math.max(1e-6, b.t - a.t));
      return a.v + (b.v - a.v) * k;
    }
  }
  return keys[keys.length - 1].v;
}
