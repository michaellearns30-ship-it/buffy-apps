// Art styles and building eras. Colours and shapes come from here, so every
// part of the scene changes together when the style switches.

// The six named looks of the Style tool, then the older looks kept under
// "More looks". Chicago is the old Greywater look, unchanged.
export const LOOKS = ['chicago', 'realistic', 'lego', 'minecraft', 'anime', 'cartoon'];
export const EXTRA_LOOKS = ['pixel', 'paper', 'lowpoly', 'neon', 'clay'];
export const STYLES = [...LOOKS, ...EXTRA_LOOKS];

export const STYLE_LABEL = {
  chicago: 'Chicago', realistic: 'Realistic', lego: 'Lego bricks', minecraft: 'Minecraft blocks',
  anime: 'Anime', cartoon: 'Cartoon', pixel: 'Pixel', paper: 'Paper cut-out', lowpoly: 'Low-poly',
  neon: 'Neon night', clay: 'Clay',
};

// Short numbers for saves. A tile or a piece stores only its own style, and
// only when it differs from the one it inherits, so saves stay small.
export const STYLE_CODE = {
  chicago: 0, realistic: 1, lego: 2, minecraft: 3, anime: 4, cartoon: 5,
  pixel: 6, paper: 7, lowpoly: 8, neon: 9, clay: 10,
};
const CODE_STYLE = Object.fromEntries(Object.entries(STYLE_CODE).map(([k, v]) => [v, k]));

export function normalizeStyleKey(key) {
  if (key === 'greywater' || key == null || key === '') return 'chicago';
  return STYLES.includes(key) ? key : 'chicago';
}

// Realistic photo surface per Chicago house type: 1 brick, 2 greystone,
// 4 plain wall with damp strip only (stucco and frame houses). Shared by the
// house builder and the edited-window trim so both pick the same colour.
export function chicagoWallSurf(era) {
  const id = (era && era.id) || '';
  if (id === 'chi_greystone' || id === 'chi_greystone_tan' || id === 'chi_twflat_grey' || id === 'chi_ridge_hip' || id === 'chi_church') return 2;
  if (id === 'chi_bungalow' || id === 'chi_bungalow_tan' || id === 'chi_bungalow_brown' || id === 'chi_bungalow_orange'
    || id === 'chi_twflat' || id === 'chi_twflat_brown' || id === 'chi_twflat_orange'
    || id === 'chi_cottage_brick' || id === 'chi_cottage_brown'
    || id === 'chi_ridge_gable' || id === 'chi_ridge_tower' || id === 'chi_store' || id === 'chi_school') return 1;
  if (id === 'chi_cottage_stucco' || id === 'chi_cottage_frame' || id === 'chi_ridge_stucco') return 4;
  return 0;
}
export function packStyle(key) { return STYLE_CODE[normalizeStyleKey(key)]; }
export function unpackStyle(code) { return CODE_STYLE[code] || 'chicago'; }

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
    sky: '#7fd3ff',
    fog: '#8bd8ff', fogNear: 70, fogFar: 185,
    sun: '#fff3c4', sunI: 1.55,
    ambientSky: '#dff2ff', ambientGround: '#a7d9a0', ambientI: 2.1,
    ground: ['#000000', '#52d45c', '#8d97a6', '#fff6e0', '#d89a52', '#2f9fe8', '#ffd83d'],
    wet: 0,
    grass: { count: 1600, flowerCount: 200, height: 0.42, radius: 10 },
    leaf: ['#2fbf4e', '#46d45b', '#229e3b'],
    trunk: '#9a5b2e',
    rock: '#aeb7c2', metal: '#788692', wood: '#c07a36',
    outline: true, outlineCol: '#1a1111', outlineSize: 0.11,
    flat: true,
    cartoon: true,
    blocky: 0,
    width: 1.28, floorH: 0.80,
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
  // Real brick and stone in neutral daylight. Less fog, natural wall hues,
  // extra trim, gutters, shingle rows and window frames in geometry and shader.
  realistic: {
    sky: '#d7e2e6',
    skyTop: '#8fb3cc',
    fog: '#d7e2e6', fogNear: 38, fogFar: 120,
    sun: '#fff4e0', sunI: 1.25,
    ambientSky: '#e8f1f6', ambientGround: '#8b8d7d', ambientI: 1.08,
    ground: ['#000000', '#7d9860', '#858782', '#c2beb1', '#987f63', '#587f94', '#8aa16d'],
    wet: 0,
    grass: { count: 1800, flowerCount: 200, height: 0.26, radius: 10 },
    leaf: ['#64855b', '#769668', '#55754e'],
    trunk: '#715b47',
    rock: '#a5a095', metal: '#8c9093', wood: '#8b7055',
    outline: false,
    flat: false,
    blocky: 0,
    width: 0.95, floorH: 1.07,
    realistic: true,
  },
  // Bright injection-moulded plastic. Smooth brick faces with straight seams
  // and mixed brick-box colours; round studs sit on flat top faces only.
  lego: {
    sky: '#74cfff',
    fog: '#8fd8ff', fogNear: 62, fogFar: 170,
    sun: '#ffffff', sunI: 1.22,
    ambientSky: '#ffffff', ambientGround: '#a8cbe0', ambientI: 1.15,
    ground: ['#000000', '#3ec24d', '#8b96a3', '#f2f4f6', '#e09a3e', '#2a8fe0', '#f2c21a'],
    wet: 0,
    grass: { count: 700, flowerCount: 120, height: 0.26, radius: 10 },
    leaf: ['#2fbf44', '#46d45b', '#20a437'],
    trunk: '#c27b35',
    rock: '#9aa4ae', metal: '#c9d0d8', wood: '#d8943f',
    outline: false,
    flat: false,
    blocky: 0,
    width: 1.06, floorH: 0.94,
    lego: true,
  },
  // Minecraft-like blocks: sizes snap to half units, colours snap to a small
  // pixel palette, and the shader lays a 0.25-unit pixel texture on each face.
  minecraft: {
    sky: '#78b7ff',
    fog: '#a9d3ff', fogNear: 50, fogFar: 145,
    sun: '#fff6d8', sunI: 1.0,
    ambientSky: '#e0edff', ambientGround: '#6d8b55', ambientI: 0.95,
    ground: ['#000000', '#5a9e37', '#7f7f7f', '#a8a8a8', '#7a5a3a', '#3b6fa0', '#c9b28a'],
    wet: 0,
    grass: { count: 500, flowerCount: 90, height: 0.22, radius: 9 },
    leaf: ['#3a9d2f', '#4caf36', '#2e8a27'],
    trunk: '#6b4d2e',
    rock: '#7d7d7d', metal: '#9aa0a6', wood: '#9c6b3f',
    outline: false,
    flat: false,
    blocky: 0.5,
    width: 1.0, floorH: 1.0,
    minecraft: true,
  },
  // Anime: slender, tall, delicate shapes with thin ink outlines and one cel
  // shadow step. Cartoon is squat, chunky and bold with a thick outline.
  anime: {
    sky: '#b9e2ff',
    fog: '#d2ecff', fogNear: 75, fogFar: 195,
    sun: '#ffffff', sunI: 1.6,
    ambientSky: '#f6fbff', ambientGround: '#b4d2e8', ambientI: 1.9,
    ground: ['#000000', '#9be8c2', '#cfdaec', '#ffffff', '#eccfa7', '#5fc8f2', '#ffb1de'],
    wet: 0,
    grass: { count: 1300, flowerCount: 220, height: 0.30, radius: 10 },
    leaf: ['#63d99b', '#84efb4', '#4ec78a'],
    trunk: '#b98b70',
    rock: '#cfdceb', metal: '#b8c4d6', wood: '#e0b080',
    outline: true, outlineCol: '#1a2742', outlineSize: 0.033,
    flat: true,
    anime: true,
    blocky: 0,
    width: 0.88, floorH: 1.16,
  },
};

// Chicago is the old default Greywater look, kept exactly as the default.
ART.chicago = ART.greywater;

// Small colour palettes for the two toy/block looks. The Lego box holds the
// primaries, white and grey. Bricks pick from this list per brick.
export const LEGO_BRICK_COLORS = [
  '#e63b2e', '#f2c21a', '#2f8fe8', '#34c44a', '#f7f7f2', '#aab2bb',
  '#ff8a1f', '#35c5d6',
];
const LEGO_PALETTE = [...LEGO_BRICK_COLORS, '#3a3f46'];
const MC_PALETTE = [
  '#5a9e37', '#3f7f2a', '#7a5a3a', '#9c6b3f', '#7f7f7f', '#9a9a9a',
  '#4b4b4b', '#b06a4a', '#c9b28a', '#d9d4c4', '#3b6fa0', '#2f5a85',
  '#b03a2e', '#e0b84a', '#6d4c41', '#2e6e3b', '#a8a8a8', '#e8e4d8',
];

function nearestPalette(c, palette) {
  let best = palette[0], bestD = Infinity;
  for (const p of palette) {
    const q = parse(p);
    const d = (q[0] - c[0]) ** 2 + (q[1] - c[1]) ** 2 + (q[2] - c[2]) ** 2;
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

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
    houseType: 'bungalow', shop: false, roofType: 'curvedHipLow', windowType: 'band', floorH: 1.42, w: 0.96, d: 1.36 },
  { id: 'chi_bungalow_tan', wall: '#b18b63', wall2: '#93714f', trim: '#e0d8c6', roof: '#52504a', roof2: '#3f3d38', window: '#26323a', door: '#3d2b20',
    houseType: 'bungalow', shop: false, roofType: 'curvedHipLow', windowType: 'band', floorH: 1.38, w: 0.96, d: 1.36 },
  { id: 'chi_bungalow_brown', wall: '#7a4a36', wall2: '#633a2b', trim: '#d8cdb8', roof: '#4b4d4a', roof2: '#3a3c39', window: '#26323a', door: '#3d2b20',
    houseType: 'bungalow', shop: false, roofType: 'curvedHipLow', windowType: 'band', floorH: 1.44, w: 0.96, d: 1.36 },
  { id: 'chi_bungalow_orange', wall: '#b5653a', wall2: '#96502d', trim: '#e0d5c0', roof: '#4f4d48', roof2: '#3c3a35', window: '#26323a', door: '#3d2b20',
    houseType: 'bungalow', shop: false, roofType: 'curvedHipLow', windowType: 'band', floorH: 1.40, w: 0.96, d: 1.36 },
  { id: 'chi_twflat', wall: '#8f4a36', wall2: '#733a2a', trim: '#d5c4aa', roof: '#454744', roof2: '#343633', window: '#26323a', door: '#3d2b20',
    houseType: 'twflat', shop: false, roofType: 'falseFront', windowType: 'band', floorH: 1.32, w: 0.92, d: 1.60 },
  { id: 'chi_twflat_grey', wall: '#a7a296', wall2: '#8c877c', trim: '#c8c2b3', roof: '#4b4d4b', roof2: '#393b39', window: '#26323a', door: '#3d2b20',
    houseType: 'twflat', shop: false, roofType: 'falseFront', windowType: 'band', floorH: 1.28, w: 0.92, d: 1.60 },
  { id: 'chi_twflat_brown', wall: '#7d4b36', wall2: '#653b2b', trim: '#d5c4aa', roof: '#454744', roof2: '#343633', window: '#26323a', door: '#3d2b20',
    houseType: 'twflat', shop: false, roofType: 'falseFront', windowType: 'band', floorH: 1.34, w: 0.92, d: 1.60 },
  { id: 'chi_twflat_orange', wall: '#ad5f38', wall2: '#8f4b2c', trim: '#dccbb0', roof: '#474946', roof2: '#353735', window: '#26323a', door: '#3d2b20',
    houseType: 'twflat', shop: false, roofType: 'falseFront', windowType: 'band', floorH: 1.30, w: 0.92, d: 1.60 },
  { id: 'chi_greystone', wall: '#aaa69b', wall2: '#908c82', trim: '#cfc9ba', roof: '#4b4d4c', roof2: '#393b3a', window: '#26323a', door: '#3d2b20',
    houseType: 'greystone', shop: false, roofType: 'falseFront', windowType: 'band', floorH: 1.28, w: 0.94, d: 1.66 },
  { id: 'chi_greystone_tan', wall: '#b8ab93', wall2: '#9d907a', trim: '#d8cfbd', roof: '#4b4d4c', roof2: '#393b3a', window: '#26323a', door: '#3d2b20',
    houseType: 'greystone', shop: false, roofType: 'falseFront', windowType: 'band', floorH: 1.24, w: 0.94, d: 1.66 },
  { id: 'chi_cottage_stucco', wall: '#d8d2c2', wall2: '#bdb6a4', trim: '#67584a', stone: '#8f8c82', roof: '#565049', roof2: '#423d37', window: '#26323a', door: '#4d3626',
    houseType: 'frame', gable: 'front', shop: false, roofType: 'steepGable', windowType: 'band', floorH: 1.22, w: 0.90, d: 1.44 },
  { id: 'chi_cottage_frame', wall: '#8d9a8a', wall2: '#7a8776', trim: '#e6e0d0', stone: '#8f8c82', roof: '#4d4f4a', roof2: '#3b3c38', window: '#26323a', door: '#3f2d20',
    houseType: 'frame', gable: 'side', shop: false, roofType: 'steepGable', windowType: 'band', floorH: 1.20, w: 0.90, d: 1.44 },
  { id: 'chi_cottage_brick', wall: '#8b5340', wall2: '#714132', trim: '#ddd3bd', stone: '#89867d', roof: '#4f4d48', roof2: '#3b3a35', window: '#26323a', door: '#3b2a1f',
    houseType: 'cottage', gable: 'front', shop: false, roofType: 'steepGable', windowType: 'band', floorH: 1.16, w: 0.84, d: 1.36 },
  { id: 'chi_cottage_brown', wall: '#7a4a38', wall2: '#633a2c', trim: '#ddd3bd', stone: '#89867d', roof: '#4f4d48', roof2: '#3b3a35', window: '#26323a', door: '#3b2a1f',
    houseType: 'cottage', gable: 'front', shop: false, roofType: 'steepGable', windowType: 'band', floorH: 1.14, w: 0.84, d: 1.36 },
  { id: 'chi_ridge_gable', wall: '#964f3b', wall2: '#7d3f2e', trim: '#e0d6c0', stone: '#938f83', roof: '#4f4b46', roof2: '#3c3935', window: '#26323a', door: '#3d2b20',
    houseType: 'ridge', style: 'gable', shop: false, roofType: 'steepGable', windowType: 'band', floorH: 1.32, w: 1.16, d: 1.82 },
  { id: 'chi_ridge_hip', wall: '#b0a99a', wall2: '#968f80', trim: '#e3dbc8', stone: '#928f85', roof: '#4d4d49', roof2: '#3a3a37', window: '#26323a', door: '#3d2b20',
    houseType: 'ridge', style: 'hip', shop: false, roofType: 'curvedHip', windowType: 'band', floorH: 1.34, w: 1.20, d: 1.88 },
  { id: 'chi_ridge_tower', wall: '#9a523c', wall2: '#82412f', trim: '#e0d6c0', stone: '#938f83', roof: '#4d4a45', roof2: '#393734', window: '#26323a', door: '#3d2b20',
    houseType: 'ridge', style: 'tower', shop: false, roofType: 'steepGable', windowType: 'band', floorH: 1.30, w: 1.20, d: 1.88 },
  { id: 'chi_ridge_stucco', wall: '#cfc7b4', wall2: '#b6ae99', trim: '#6f6354', stone: '#8f8c82', roof: '#4b4c47', roof2: '#393a36', window: '#26323a', door: '#4a3323',
    houseType: 'ridge', style: 'hip', shop: false, roofType: 'curvedHip', windowType: 'band', floorH: 1.34, w: 1.18, d: 1.84 },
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
  if (style === 'greywater' || style === 'chicago') {
    const g = lum(c);
    const cool = [g * 0.92, g * 0.98, g * 1.04];
    return toHex(mix(cool, c, 0.52).map((v) => v * 0.74 + 0.015));
  }
  if (style === 'cartoon') {
    // bold toy-box primaries: heavy saturation and a bright lift. Neutral
    // greys have no hue to push, so they take strong toy colours by tone:
    // golden trim, orange walls, blue roofs and deep blue shadows.
    const g = lum(c);
    if (Math.max(...c) - Math.min(...c) < 0.10) {
      if (g > 0.72) return '#ffcc33';
      if (g > 0.48) return '#f5762a';
      if (g > 0.27) return '#2a70dc';
      return '#1a3375';
    }
    const out = mix([g, g, g], c, 1.72);
    return toHex(out.map((v) => clamp01(v * 1.12 + 0.02)));
  }
  if (style === 'realistic') {
    // natural daylight masonry: keep the real wall hue, only a light warm
    // stone cast, and open the shadows so red brick and cream trim read true
    const g = lum(c);
    let out = mix(c, [g, g, g], 0.10);
    out = mix(out, [1.0, 0.96, 0.88], 0.08);
    return toHex(out.map((v) => clamp01(v * 1.04 + 0.07)));
  }
  if (style === 'lego') return nearestPalette(c, LEGO_PALETTE);
  if (style === 'minecraft') return nearestPalette(c, MC_PALETTE);
  if (style === 'anime') {
    // clean, cool pastel: lighter and airier than Cartoon
    const g = lum(c);
    const out = mix([g, g, g], c, 1.55);
    return toHex([out[0] * 0.93, out[1] * 0.99, out[2] * 1.09].map((v) => clamp01(v * 0.86 + 0.13)));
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
