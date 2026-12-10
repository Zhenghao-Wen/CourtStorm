// ---------------------------------------------------------------------------
// CourtStorm — shared constants. 1 world unit = 1 metre, Y is up.
// The court runs along X, the width along Z. The home team attacks +X for the
// whole game (arcade convention) and the away team attacks -X.
// ---------------------------------------------------------------------------

export const COURT = {
  length: 28.65,
  width: 15.24,
  halfL: 14.325,
  halfW: 7.62,
  rimHeight: 3.05,
  rimRadius: 0.2286,
  rimTube: 0.014,
  rimX: 12.75,
  backboardX: 13.105,
  backboardHalfW: 0.915,
  backboardBottom: 2.9,
  backboardTop: 3.95,
  threeRadius: 7.24,
  cornerZ: 6.7,
  cornerArcX: 10.03,
  paintHalfW: 2.44,
  ftX: 8.535,
  ftRadius: 1.8,
  restrictedRadius: 1.25,
  centerRadius: 1.8,
  apron: 2.6,
};

export const HOME_ATTACK = 1; // +X
export const AWAY_ATTACK = -1;

export const GRAVITY = 9.81;
export const BALL_RADIUS = 0.12;

export const COLORS = {
  home: 0xc8102e,
  homeAlt: 0x0a0e17,
  homeTrim: 0xf6c453,
  away: 0x0c1e33,
  awayAlt: 0x31d7e8,
  awayTrim: 0x31d7e8,
  skin: [0x8d5524, 0xc68642, 0xe0ac69, 0x6b4226, 0xa9713c, 0xf1c27d],
  hair: [0x0b0b0b, 0x1c1c1c, 0x2a1a0e, 0x3d2b1f, 0x120f0d],
  wood: 0xc99a62,
  line: 0xf5efe2,
  paint: 0x10233c,
};

export const DIFFICULTY = {
  rookie: {
    key: 'rookie',
    label: '新秀',
    aiSpeed: 0.9,
    aiShot: 0.86,
    aiReact: 1.35,
    aiSteal: 0.7,
    aiPass: 0.9,
    userShot: 1.1,
    helpSpeed: 0.85,
  },
  pro: {
    key: 'pro',
    label: '职业',
    aiSpeed: 1.0,
    aiShot: 0.98,
    aiReact: 1.0,
    aiSteal: 1.0,
    aiPass: 1.0,
    userShot: 1.0,
    helpSpeed: 1.0,
  },
  allstar: {
    key: 'allstar',
    label: '全明星',
    aiSpeed: 1.035,
    aiShot: 1.07,
    aiReact: 0.72,
    aiSteal: 1.18,
    aiPass: 1.05,
    userShot: 0.95,
    helpSpeed: 1.12,
  },
};

export const QUARTER_OPTIONS = [
  { minutes: 2, label: '闪电战 · 2 分钟' },
  { minutes: 4, label: '标准赛 · 4 分钟' },
  { minutes: 6, label: '经典赛 · 6 分钟' },
  { minutes: 12, label: 'NBA · 12 分钟' },
];

export const TEAMS = {
  home: {
    id: 'home',
    name: '上海风暴',
    shortName: '风暴',
    abbr: 'SH',
    city: '上海',
    attack: HOME_ATTACK,
    color: '#d81e35',
    accent: '#f6c453',
    jersey: 0xc8102e,
    shorts: 0xb00e28,
    trim: 0xf6c453,
    text: '#ffffff',
  },
  away: {
    id: 'away',
    name: '洛杉矶烈焰',
    shortName: '烈焰',
    abbr: 'LA',
    city: '洛杉矶',
    attack: AWAY_ATTACK,
    color: '#31d7e8',
    accent: '#ff5a3c',
    jersey: 0x0c1e33,
    shorts: 0x0a182a,
    trim: 0x31d7e8,
    text: '#c9f8ff',
  },
};

export const KIT_PRESETS = {
  home: [
    { key: 'classic', label: '经典红金', jersey: 0xc8102e, shorts: 0xb00e28, trim: 0xf6c453 },
    { key: 'blackgold', label: '黑金', jersey: 0x141a24, shorts: 0x0b111a, trim: 0xf6c453 },
    { key: 'navyred', label: '深蓝红', jersey: 0x14284a, shorts: 0x0b1a32, trim: 0xe5243b },
    { key: 'forest', label: '墨绿金', jersey: 0x122a23, shorts: 0x0a1c17, trim: 0xf6c453 },
  ],
  away: [
    { key: 'cyan', label: '青黑', jersey: 0x0c1e33, shorts: 0x0a182a, trim: 0x31d7e8 },
    { key: 'purple', label: '紫青', jersey: 0x2b1746, shorts: 0x1a0f2c, trim: 0x31d7e8 },
    { key: 'blackorange', label: '黑橙', jersey: 0x14171e, shorts: 0x0b0e13, trim: 0xff5a3c },
    { key: 'teal', label: '墨绿青', jersey: 0x0e2a2b, shorts: 0x081b1c, trim: 0x31d7e8 },
  ],
};

export const SHOE_TONES = [
  { key: 'white', label: '白色', color: 0xf0f2f6 },
  { key: 'black', label: '黑色', color: 0x161a22 },
  { key: 'volt', label: '荧光绿', color: 0xb8ff3a },
];

export const ROLES = [
  { key: 'PG', label: '控卫', short: 'PG' },
  { key: 'SG', label: '分卫', short: 'SG' },
  { key: 'SF', label: '小前', short: 'SF' },
  { key: 'PF', label: '大前', short: 'PF' },
  { key: 'C', label: '中锋', short: 'C' },
];

function player(partial) {
  return {
    speed: 80,
    accel: 80,
    handle: 80,
    pass: 80,
    three: 75,
    mid: 78,
    layup: 82,
    steal: 75,
    block: 55,
    rebound: 60,
    strength: 70,
    stamina: 85,
    ...partial,
  };
}

export const ROSTERS = {
  home: [
    player({
      name: '陈昊',
      number: 3,
      role: 'PG',
      height: 1.88,
      skin: 1,
      hair: 0,
      speed: 90,
      handle: 93,
      pass: 89,
      three: 80,
      mid: 82,
      layup: 86,
      steal: 84,
      block: 42,
      rebound: 52,
      strength: 62,
      stamina: 92,
      headband: true,
      wrist: true,
    }),
    player({
      name: '林宇',
      number: 11,
      role: 'SG',
      height: 1.96,
      skin: 2,
      hair: 1,
      speed: 87,
      handle: 85,
      pass: 78,
      three: 94,
      mid: 89,
      layup: 84,
      steal: 78,
      block: 46,
      rebound: 56,
      strength: 66,
      stamina: 88,
      sleeve: true,
    }),
    player({
      name: '高远',
      number: 24,
      role: 'SF',
      height: 2.01,
      skin: 4,
      hair: 0,
      speed: 85,
      handle: 79,
      pass: 80,
      three: 85,
      mid: 83,
      layup: 88,
      steal: 76,
      block: 68,
      rebound: 72,
      strength: 78,
      stamina: 87,
      headband: true,
    }),
    player({
      name: '赵天',
      number: 32,
      role: 'PF',
      height: 2.06,
      skin: 0,
      hair: 2,
      speed: 77,
      handle: 69,
      pass: 72,
      three: 73,
      mid: 77,
      layup: 85,
      steal: 66,
      block: 81,
      rebound: 86,
      strength: 88,
      stamina: 84,
    }),
    player({
      name: '韩硕',
      number: 55,
      role: 'C',
      height: 2.13,
      skin: 3,
      hair: 0,
      speed: 69,
      handle: 59,
      pass: 64,
      three: 46,
      mid: 64,
      layup: 88,
      steal: 58,
      block: 92,
      rebound: 94,
      strength: 95,
      stamina: 80,
      headband: true,
    }),
  ],
  away: [
    player({
      name: 'D. Rivers',
      number: 1,
      role: 'PG',
      height: 1.85,
      skin: 3,
      hair: 0,
      speed: 94,
      handle: 92,
      pass: 92,
      three: 84,
      mid: 85,
      layup: 87,
      steal: 88,
      block: 40,
      rebound: 50,
      strength: 60,
      stamina: 93,
      wrist: true,
    }),
    player({
      name: 'M. Carter',
      number: 8,
      role: 'SG',
      height: 1.98,
      skin: 1,
      hair: 1,
      speed: 88,
      handle: 86,
      pass: 78,
      three: 90,
      mid: 91,
      layup: 85,
      steal: 81,
      block: 48,
      rebound: 58,
      strength: 68,
      stamina: 89,
      sleeve: true,
    }),
    player({
      name: 'J. Brooks',
      number: 23,
      role: 'SF',
      height: 2.03,
      skin: 0,
      hair: 2,
      speed: 86,
      handle: 80,
      pass: 82,
      three: 82,
      mid: 84,
      layup: 90,
      steal: 77,
      block: 72,
      rebound: 74,
      strength: 82,
      stamina: 88,
      headband: true,
    }),
    player({
      name: 'T. Coleman',
      number: 34,
      role: 'PF',
      height: 2.08,
      skin: 2,
      hair: 3,
      speed: 76,
      handle: 70,
      pass: 71,
      three: 74,
      mid: 78,
      layup: 86,
      steal: 68,
      block: 84,
      rebound: 88,
      strength: 90,
      stamina: 85,
      headband: true,
    }),
    player({
      name: 'A. Kane',
      number: 45,
      role: 'C',
      height: 2.16,
      skin: 4,
      hair: 0,
      speed: 67,
      handle: 55,
      pass: 60,
      three: 42,
      mid: 62,
      layup: 89,
      steal: 55,
      block: 95,
      rebound: 96,
      strength: 97,
      stamina: 80,
    }),
  ],
};

// Formation spots in normalized court coordinates (relative to the attacking
// basket, +X). Used by the AI and for inbound resets.
export const FORMATION = [
  { key: 'PG', x: 4.0, z: 0.0 },
  { key: 'SG', x: 6.6, z: 5.3 },
  { key: 'SF', x: 6.4, z: -5.3 },
  { key: 'PF', x: 8.7, z: 2.9 },
  { key: 'C', x: 9.2, z: -2.1 },
];

export const SETTINGS_DEFAULT = {
  quarterMinutes: 4,
  difficulty: 'pro',
  quality: 'high',
  camera: 'third',
  inputMode: 'auto',
  sound: true,
  music: true,
  crowd: true,
  slowMo: true,
  replays: true,
  showHints: true,
  kitHome: 0,
  kitAway: 0,
  shoeTone: 0,
};

export const SAVE_KEY = 'courtstorm.settings.v1';

// Convert a court-relative x offset (from the rim, toward mid-court) into a
// world position for the given attacking direction.
export function courtX(sign, offsetFromRim) {
  return sign * (COURT.rimX - offsetFromRim);
}

export function hoopPoint(sign = 1) {
  return { x: sign * COURT.rimX, y: COURT.rimHeight, z: 0 };
}

export function isThreePointer(x, z, attackSign) {
  const localX = x * attackSign;
  const dist = Math.hypot(COURT.rimX - localX, z);
  if (dist > COURT.threeRadius) return true;
  // Corner three: beyond the straight sideline segment.
  if (Math.abs(z) > COURT.cornerZ && localX > COURT.cornerArcX) return true;
  return false;
}

export function isInPaint(x, z, attackSign) {
  const localX = x * attackSign;
  return localX >= COURT.ftX && localX <= COURT.halfL && Math.abs(z) <= COURT.paintHalfW;
}

export function isOutOfBounds(x, z, margin = 0) {
  return (
    Math.abs(x) > COURT.halfL + margin || Math.abs(z) > COURT.halfW + margin
  );
}

export function shotDistance(x, z, attackSign) {
  return Math.hypot(x - attackSign * COURT.rimX, z);
}
