// Art styles and building eras. Colours and shapes come from here, so every
// part of the scene changes together when the style switches.

export const STYLES = ['greywater', 'cartoon', 'pixel', 'paper', 'lowpoly', 'neon', 'clay'];

export const STYLE_LABEL = { greywater: 'Greywater', cartoon: 'Cartoon', pixel: 'Pixel', paper: 'Paper cut-out', lowpoly: 'Low-poly', neon: 'Neon night', clay: 'Clay' };

// index 0 void, 1 grass, 2 cement, 3 sidewalk, 4 dirt, 5 water, 6 flowers
export const ART = {
  greywater: {
    sky: '#8b99a1',
    fog: '#8b99a1', fogNear: 30, fogFar: 105,
    sun: '#ffd0a0', sunI: 0.95,
    ambientSky: '#93a7b3', ambientGround: '#363e3a', ambientI: 0.62,
    ground: ['#000000', '#4d5a46', '#31363b', '#4b5155', '#584937', '#28353d', '#44572f'],
    wet: 0.55,
    grass: { count: 2400, flowerCount: 300, height: 0.26, radius: 11 },
    leaf: ['#56724c', '#617e54', '#4a6444'],
    trunk: '#5a493c',
    rock: '#5d6164', metal: '#4a5055', wood: '#57453a',
    outline: false,
    flat: false,
    blocky: 0,
    width: 1.0, floorH: 1.0,
  },
  cartoon: {
    sky: '#bfe6f5',
    fog: '#bfe6f5', fogNear: 55, fogFar: 120,
    sun: '#fff3c4', sunI: 1.55,
    ambientSky: '#dff2ff', ambientGround: '#a7d9a0', ambientI: 2.1,
    ground: ['#000000', '#69c05a', '#727a84', '#e9eef0', '#c79a5e', '#4aa9e0', '#8ede6e'],
    wet: 0,
    grass: { count: 2000, flowerCount: 400, height: 0.4, radius: 10 },
    leaf: ['#3fae54', '#54c85f', '#2f9448'],
    trunk: '#8a5a3a',
    rock: '#a9b0b6', metal: '#7e8b93', wood: '#b3743f',
    outline: true, outlineCol: '#1b2228', outlineSize: 0.055,
    flat: true,
    blocky: 0,
    width: 1.16, floorH: 0.9,
  },
  pixel: {
    sky: '#2b3a56',
    fog: '#2b3a56', fogNear: 48, fogFar: 120,
    sun: '#ffe7b0', sunI: 1.45,
    ambientSky: '#a8bcd8', ambientGround: '#3c4a44', ambientI: 0.95,
    ground: ['#000000', '#3f7a3a', '#5a5f68', '#868c92', '#7a5a38', '#2c5773', '#78b34a'],
    wet: 0,
    grass: { count: 2400, flowerCount: 250, height: 0.34, radius: 10 },
    leaf: ['#2f6b34', '#3d7d3c', '#27522c'],
    trunk: '#4d3826',
    rock: '#5b6068', metal: '#42474f', wood: '#5d4530',
    outline: false,
    flat: false,
    blocky: 0.5,
    width: 1.05, floorH: 0.95,
  },
  // Card stock on a table: every piece is a cut card with a light cut edge,
  // one flat matte tone per face, a soft shadow under it and no lighting at all.
  paper: {
    sky: '#ece2cf',
    fog: '#ece2cf', fogNear: 62, fogFar: 165,
    sun: '#fff8ea', sunI: 0,
    ambientSky: '#fffdf6', ambientGround: '#cfc6b3', ambientI: 0,
    ground: ['#000000', '#b9c49b', '#d0c9b8', '#e4dccb', '#c4a47f', '#adc5d6', '#d2bda6'],
    wet: 0,
    grass: { count: 1300, flowerCount: 120, height: 0.22, radius: 10 },
    leaf: ['#9cb681', '#89a271', '#b1c396'],
    trunk: '#b58f68',
    rock: '#cfc3b0', metal: '#9a9a92', wood: '#bf9d79',
    outline: false,
    flat: true,
    blocky: 0,
    width: 1.0, floorH: 1.0,
    paper: true,
    paperEdge: '#fdf8ec',
    paperEdgeWidth: 0.07,
    paperShadow: '#8a7d69',
  },
  // Big flat triangles, one tone per face, one sun and no shine. Bright and
  // cool: teal, sand, moss, slate, clay red, off-white.
  lowpoly: {
    sky: '#a6d7e2',
    fog: '#a6d7e2', fogNear: 60, fogFar: 155,
    sun: '#fff5de', sunI: 1.32,
    ambientSky: '#d9eff6', ambientGround: '#71826c', ambientI: 1.02,
    ground: ['#000000', '#86b363', '#939fa6', '#d2d6cc', '#cba97a', '#3597bd', '#a3c96e'],
    wet: 0,
    grass: { count: 300, flowerCount: 100, height: 0.16, radius: 8 },
    leaf: ['#4f9c5c', '#64ae66', '#3f8753'],
    trunk: '#7d5c46',
    rock: '#8f9ca5', metal: '#5f6e76', wood: '#aa7a4e',
    outline: false,
    flat: false,
    blocky: 0,
    width: 1.05, floorH: 1.0,
    lowpoly: true,
    faceJitter: 0.11,
    minThick: 0.06,
    lowShadow: '#5f6f78',
  },
  // Wet city at night: dark shapes, glowing signs, painted light on the road, a
  // thin bright rim on every silhouette and a cheap rain overlay.
  neon: {
    sky: '#1b1a33',
    fog: '#241f40', fogNear: 18, fogFar: 58,
    sun: '#8fa6ff', sunI: 0,
    ambientSky: '#3a3a66', ambientGround: '#141428', ambientI: 0,
    ground: ['#000000', '#141a26', '#171a24', '#1e212a', '#1a1620', '#101a2c', '#16202a'],
    wet: 0,
    grass: { count: 1200, flowerCount: 120, height: 0.26, radius: 10 },
    leaf: ['#0b1a12', '#0e2016', '#08140e'],
    trunk: '#0d0a09',
    rock: '#12141a', metal: '#14161c', wood: '#171210',
    outline: false,
    flat: true,
    blocky: 0,
    width: 1.0, floorH: 1.0,
    neon: true,
    neonRim: '#8fd8ff',
    neonTop: '#ffcf8a',
    neonSigns: ['#ff3fa4', '#39e6ff', '#ffb43f'],
  },
  // Modelling clay on a stop-motion set: every piece is a rounded block or a
  // soft blob, matte, with light lumps and darker creases where pieces meet.
  clay: {
    sky: '#f2ddc4',
    fog: '#f2ddc4', fogNear: 46, fogFar: 120,
    sun: '#fff2dc', sunI: 1.0,
    ambientSky: '#ffe9d2', ambientGround: '#ab8770', ambientI: 1.0,
    ground: ['#000000', '#adaa66', '#c9a288', '#e5cbb0', '#be8d6b', '#8dbfd6', '#d18d79'],
    wet: 0,
    grass: { count: 380, flowerCount: 90, height: 0.19, radius: 9 },
    leaf: ['#9aa65e', '#aeb36c', '#879455'],
    grassLeaf: ['#c2bd76', '#cdc680', '#b4b46c'],
    trunk: '#a9704e',
    rock: '#c8b099', metal: '#b08a6a', wood: '#c08a5c',
    outline: false,
    flat: false,
    blocky: 0,
    width: 1.02, floorH: 1.0,
    clay: true,
    clayBevel: 0.14,
    clayShadow: '#a8826a',
    minThick: 0.06,
  },
};

// A small fixed palette. Pixel snaps every colour to the nearest one.
export const PIXEL_PALETTE = [
  '#1a1f2b', '#2b3a56', '#3f7a3a', '#2f6b34', '#5a5f68', '#868c92',
  '#7a5a38', '#2c5773', '#78b34a', '#c9a45a', '#a33b3b', '#e7e2d4',
  '#b85c4a', '#1b2228', '#4aa9e0',
];

export const ERAS = [
  { id: 'medieval', label: 'Medieval',
    wall: '#cdbb9d', wall2: '#8d6b4b', trim: '#5b3f28', roof: '#7a4a34', roof2: '#5c3626',
    window: '#2b2621', door: '#4a3121', shop: false,
    roofType: 'steepGable', windowType: 'arch', floorH: 1.5, w: 0.86, d: 0.72 },
  { id: 'modern', label: 'Modern',
    wall: '#d4d8db', wall2: '#9aa1a6', trim: '#6e747a', roof: '#6f767b', roof2: '#5a6065',
    window: '#2c3a44', door: '#3b444a', shop: true,
    roofType: 'flat', windowType: 'band', floorH: 1.45, w: 1.0, d: 0.86 },
  { id: 'oldchina', label: 'Old China',
    wall: '#dac9ae', wall2: '#8f3a2c', trim: '#7a2b21', roof: '#3f4a4d', roof2: '#2c3538',
    window: '#2a2320', door: '#6b2a1f', shop: true,
    roofType: 'curvedHip', windowType: 'lattice', floorH: 1.4, w: 0.98, d: 0.8 },
  { id: 'modernchina', label: 'Modern China',
    wall: '#e3dfd5', wall2: '#8c9096', trim: '#5e6469', roof: '#39474a', roof2: '#2a3537',
    window: '#2f3d46', door: '#41494e', shop: true,
    roofType: 'curvedHipLow', windowType: 'lattice', floorH: 1.45, w: 1.06, d: 0.9 },
  { id: 'greek', label: 'Ancient Greece',
    wall: '#e8dfcc', wall2: '#cfc3aa', trim: '#b8ab90', roof: '#b0684a', roof2: '#8f5340',
    window: '#3a332b', door: '#6d5030', shop: false,
    roofType: 'pediment', windowType: 'narrow', floorH: 1.55, w: 1.04, d: 0.82 },
  { id: 'japan', label: 'Feudal Japan',
    wall: '#e9e3d5', wall2: '#4a3a2c', trim: '#3a2e22', roof: '#3c3f42', roof2: '#2a2c2e',
    window: '#2a2420', door: '#5a4230', shop: false,
    roofType: 'deepHip', windowType: 'shoji', floorH: 1.35, w: 1.12, d: 0.78 },
  { id: 'west', label: 'Wild West',
    wall: '#c4a276', wall2: '#8f6b46', trim: '#6b4a2e', roof: '#6f4a34', roof2: '#573a29',
    window: '#332a22', door: '#4e3524', shop: true,
    roofType: 'falseFront', windowType: 'shutter', floorH: 1.45, w: 0.94, d: 0.78 },
  { id: 'deco', label: 'Art Deco',
    wall: '#e9e1d0', wall2: '#b3a68f', trim: '#c9a45a', roof: '#d7c59a', roof2: '#b8a677',
    window: '#2b3a3f', door: '#3b4145', shop: true,
    roofType: 'decoCrown', windowType: 'stack', floorH: 1.5, w: 0.95, d: 0.85 },
  { id: 'cyber', label: 'Cyberpunk',
    wall: '#3a3a46', wall2: '#2a2a34', trim: '#ff3f8e', roof: '#26262e', roof2: '#1c1c22',
    window: '#39e0ff', door: '#1c1c22', shop: true,
    roofType: 'cyberTop', windowType: 'neon', floorH: 1.4, w: 0.92, d: 0.84 },
];

export const ERA_BY_ID = Object.fromEntries(ERAS.map((e) => [e.id, e]));

// Chicago neighbourhood houses, corner store, church and school used only by the
// Beverly map. They live beside the nine build eras (not in ERAS), so the Build
// dropdown and the 13 tools keep the same list. roofType maps their roof height
// to the existing baked-light roof rises: flat/parapet -> falseFront, low hip ->
// curvedHipLow, gable -> steepGable, big hip -> curvedHip.
const BEVERLY_ERAS = [
  { id: 'chi_bungalow', wall: '#9a4f36', wall2: '#7c3c2b', trim: '#d8cdb8', roof: '#4b4d4a', roof2: '#3a3c39', window: '#26323a', door: '#3d2b20',
    houseType: 'bungalow', shop: false, roofType: 'curvedHipLow', windowType: 'band', floorH: 1.30, w: 0.84, d: 1.45 },
  { id: 'chi_bungalow_tan', wall: '#b18b63', wall2: '#93714f', trim: '#e0d8c6', roof: '#52504a', roof2: '#3f3d38', window: '#26323a', door: '#3d2b20',
    houseType: 'bungalow', shop: false, roofType: 'curvedHipLow', windowType: 'band', floorH: 1.30, w: 0.84, d: 1.45 },
  { id: 'chi_twflat', wall: '#8f4a36', wall2: '#733a2a', trim: '#d5c4aa', roof: '#454744', roof2: '#343633', window: '#26323a', door: '#3d2b20',
    houseType: 'twflat', shop: false, roofType: 'falseFront', windowType: 'band', floorH: 1.24, w: 0.84, d: 1.55 },
  { id: 'chi_twflat_grey', wall: '#a7a296', wall2: '#8c877c', trim: '#c8c2b3', roof: '#4b4d4b', roof2: '#393b39', window: '#26323a', door: '#3d2b20',
    houseType: 'twflat', shop: false, roofType: 'falseFront', windowType: 'band', floorH: 1.24, w: 0.84, d: 1.55 },
  { id: 'chi_greystone', wall: '#aaa69b', wall2: '#908c82', trim: '#cfc9ba', roof: '#4b4d4c', roof2: '#393b3a', window: '#26323a', door: '#3d2b20',
    houseType: 'greystone', shop: false, roofType: 'falseFront', windowType: 'band', floorH: 1.22, w: 0.88, d: 1.60 },
  { id: 'chi_cottage_stucco', wall: '#d8d2c2', wall2: '#bdb6a4', trim: '#67584a', stone: '#8f8c82', roof: '#565049', roof2: '#423d37', window: '#26323a', door: '#4d3626',
    houseType: 'cottage', gable: 'front', shop: false, roofType: 'steepGable', windowType: 'band', floorH: 1.12, w: 0.78, d: 1.32 },
  { id: 'chi_cottage_frame', wall: '#8d9a8a', wall2: '#7a8776', trim: '#e6e0d0', stone: '#8f8c82', roof: '#4d4f4a', roof2: '#3b3c38', window: '#26323a', door: '#3f2d20',
    houseType: 'cottage', gable: 'side', shop: false, roofType: 'steepGable', windowType: 'band', floorH: 1.12, w: 0.80, d: 1.34 },
  { id: 'chi_cottage_brick', wall: '#8b5340', wall2: '#714132', trim: '#ddd3bd', stone: '#89867d', roof: '#4f4d48', roof2: '#3b3a35', window: '#26323a', door: '#3b2a1f',
    houseType: 'cottage', gable: 'front', shop: false, roofType: 'steepGable', windowType: 'band', floorH: 1.12, w: 0.78, d: 1.32 },
  { id: 'chi_ridge_gable', wall: '#964f3b', wall2: '#7d3f2e', trim: '#e0d6c0', stone: '#938f83', roof: '#4f4b46', roof2: '#3c3935', window: '#26323a', door: '#3d2b20',
    houseType: 'ridge', style: 'gable', shop: false, roofType: 'steepGable', windowType: 'band', floorH: 1.28, w: 1.10, d: 1.72 },
  { id: 'chi_ridge_hip', wall: '#b0a99a', wall2: '#968f80', trim: '#e3dbc8', stone: '#928f85', roof: '#4d4d49', roof2: '#3a3a37', window: '#26323a', door: '#3d2b20',
    houseType: 'ridge', style: 'hip', shop: false, roofType: 'curvedHip', windowType: 'band', floorH: 1.30, w: 1.14, d: 1.78 },
  { id: 'chi_ridge_tower', wall: '#9a523c', wall2: '#82412f', trim: '#e0d6c0', stone: '#938f83', roof: '#4d4a45', roof2: '#393734', window: '#26323a', door: '#3d2b20',
    houseType: 'ridge', style: 'tower', shop: false, roofType: 'steepGable', windowType: 'band', floorH: 1.26, w: 1.14, d: 1.78 },
  { id: 'chi_ridge_stucco', wall: '#cfc7b4', wall2: '#b6ae99', trim: '#6f6354', stone: '#8f8c82', roof: '#4b4c47', roof2: '#393a36', window: '#26323a', door: '#4a3323',
    houseType: 'ridge', style: 'hip', shop: false, roofType: 'curvedHip', windowType: 'band', floorH: 1.30, w: 1.12, d: 1.74 },
  { id: 'chi_store', wall: '#8a4d39', wall2: '#713d2d', trim: '#e2d7bd', roof: '#454744', roof2: '#343633', window: '#26323a', door: '#33251c',
    awning: '#3f6a58', sign: '#ead9a8', signText: '#8f2f25',
    houseType: 'store', shop: true, roofType: 'falseFront', windowType: 'band', floorH: 1.28, w: 1.10, d: 1.52 },
  { id: 'chi_church', wall: '#9b9283', wall2: '#847b6d', trim: '#cfc6b4', stone: '#8f897d', roof: '#4d4b48', roof2: '#363533', window: '#2a3340', door: '#4b3323',
    houseType: 'church', shop: false, roofType: 'steepGable', windowType: 'band', floorH: 1.60, w: 1.72, d: 2.85 },
  { id: 'chi_school', wall: '#8f4a37', wall2: '#763b2c', trim: '#d6cab3', stone: '#938f83', roof: '#4a4c49', roof2: '#383a37', window: '#29343b', door: '#3b2a20',
    flag: '#8f2f25', houseType: 'school', shop: false, roofType: 'falseFront', windowType: 'band', floorH: 1.40, w: 2.25, d: 1.95 },
];
for (const e of BEVERLY_ERAS) ERA_BY_ID[e.id] = e;

// ---- small colour helpers -------------------------------------------------

function parse(hex) {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
}
function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
function toHex(c) {
  const f = (v) => Math.round(clamp01(v) * 255).toString(16).padStart(2, '0');
  return `#${f(c[0])}${f(c[1])}${f(c[2])}`;
}
function lum(c) { return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

// Push a colour through a style: desaturate for the wet look, saturate for the
// cartoon look, snap to palette for the pixel look.
export function styleColour(hex, style) {
  const c = parse(hex);
  if (style === 'greywater') {
    const g = lum(c);
    const cool = [g * 0.92, g * 0.98, g * 1.04];
    return toHex(mix(cool, c, 0.52).map((v) => v * 0.74 + 0.015));
  }
  if (style === 'cartoon') {
    const g = lum(c);
    return toHex(mix([g, g, g], c, 1.45).map((v) => clamp01(v * 1.06 + 0.02)));
  }
  if (style === 'paper') {
    // paper: keep most of the colour, pull it a little toward its own warm grey
    // and lift the floor, so nothing is black, neon or shiny. Cream, kraft,
    // dusty red, sage, muted blue and warm grey come out of the same rule.
    const g = lum(c);
    const clean = mix([g, g * 0.985, g * 0.925], c, 0.82);
    return toHex(clean.map((v) => clamp01(v * 0.8 + 0.1)));
  }
  if (style === 'clay') {
    // clay: warm and matte. Pull the colour a little toward warm cream, lift
    // the floor so nothing is black, and keep the saturation soft, no neon.
    const g = lum(c);
    const warm = mix([g * 1.14, g * 0.96, g * 0.78], c, 0.8);
    return toHex(warm.map((v) => clamp01(v * 0.88 + 0.1)));
  }
  if (style === 'neon') {
    // neon: keep the hue, pull it dark, and hold a floor so nothing is pure
    // black. A shape must still read against the sky.
    const g = lum(c);
    const clean = mix([g * 0.8, g * 0.85, g * 1.15], c, 0.9);
    return toHex(clean.map((v) => clamp01(v * 0.9 + 0.02)));
  }
  if (style === 'lowpoly') {
    // low-poly: brighter and more saturated than paper, with a floor so no
    // colour ever comes out black. Cool and clean: teal, sand, moss, slate.
    const g = lum(c);
    const clean = mix([g, g, g], c, 1.34);
    return toHex(clean.map((v) => clamp01(v * 0.99 + 0.07)));
  }
  // pixel: nearest palette entry in rgb space
  let best = PIXEL_PALETTE[0];
  let bestD = Infinity;
  for (const p of PIXEL_PALETTE) {
    const q = parse(p);
    const d = (q[0] - c[0]) ** 2 + (q[1] - c[1]) ** 2 + (q[2] - c[2]) ** 2;
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

export function shade(hex, amount) {
  const c = parse(hex);
  if (amount >= 0) return toHex(mix(c, [1, 1, 1], amount));
  return toHex(mix(c, [0, 0, 0], -amount));
}

export function hexToRgb01(hex) {
  const c = parse(hex);
  return [c[0], c[1], c[2]];
}
