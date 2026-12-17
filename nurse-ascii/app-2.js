'use strict';

/* =====================================================================
   8. BEVERLY STREET DRESSING: HOUSES, LAMPS, GREEN SIGN, WET GROUND
   ===================================================================== */
const WALL_COLS = ['#0b1513', '#0d1816', '#0c1614', '#0a1311', '#0e1916', '#0c1715'];
const ROOF_COLS = ['#111c18', '#13201b', '#0f1a16', '#15211c', '#121d19'];
const HOUSE_LEFT = [[-5.0, 1.4], [2.2, 8.0], [9.0, 14.8], [15.8, 21.6], [22.6, 28.4], [29.4, 35.2], [36.2, 42.3], [43.5, 50.2]];
const HOUSE_RIGHT = [[-4.5, 2.2], [3.2, 9.2], [10.3, 16.0], [17.0, 22.9], [23.9, 29.8], [30.8, 37.0], [38.0, 44.6], [45.8, 52.0]];

function makeHouse(side, seg, idx, special) {
  const z0 = seg[0], z1 = seg[1];
  const porch = special && special.porch ? special.porch : null;
  const porchZ = porch ? porch.z : (z0 + z1) / 2;
  const windows = [];
  const slots = [z0 + 1.35, z1 - 1.35];
  for (let i = 0; i < 2; i++) {
    const zc = slots[i];
    if (Math.abs(zc - porchZ) < 0.85) continue;
    const kind = special && special.windows ? special.windows[i] : 'dark';
    let col = '#0b1614', lit = false, rgb = PALETTE.gold, glow = 0;
    if (kind === 'gold') { col = '#c39752'; lit = true; rgb = PALETTE.gold; glow = 0.26; }
    else if (kind === 'goldDim') { col = '#8f6d3b'; lit = true; rgb = PALETTE.gold; glow = 0.14; }
    else if (kind === 'green') { col = '#58ad80'; lit = true; rgb = PALETTE.green; glow = 0.2; }
    else if (kind === 'dim') { col = '#183029'; }
    windows.push({ z0: zc - 0.40, z1: zc + 0.40, y0: 1.28, y1: 2.22, zc, col, lit, rgb, glow, kind });
  }
  const ci = (idx + (side > 0 ? 2 : 0)) % WALL_COLS.length;
  return {
    side, z0, z1, mid: (z0 + z1) / 2,
    h: 4.05 + ((idx + (side > 0 ? 1 : 0)) % 3) * 0.32,
    rise: 1.22 + ((idx + (side > 0 ? 1 : 0)) % 2) * 0.22,
    wall: WALL_COLS[ci], roof: ROOF_COLS[(ci + idx) % ROOF_COLS.length],
    sideCol: '#060e0c', gableCol: '#0e1a16', trim: '#293a32',
    windows,
    porch: porch ? { z: porchZ, light: porch.light, rgb: porch.light === 'green' ? PALETTE.green : PALETTE.gold } : null
  };
}

const HOUSE_SPECIAL = {
  L2: { porch: { z: 11.85, light: 'gold' }, windows: ['dim', 'gold'] },
  R2: { porch: { z: 13.25, light: 'green' }, windows: ['dim', 'green'] },
  L3: { porch: { z: 18.7, light: 'gold' }, windows: ['goldDim', 'dim'] },
  R3: { porch: { z: 20.0, light: 'gold' }, windows: ['goldDim', 'dim'] },
  L5: { porch: { z: 32.1, light: 'gold' }, windows: ['goldDim', 'dim'] },
  R5: { porch: { z: 34.1, light: 'gold' }, windows: ['dim', 'goldDim'] },
  L6: { windows: ['dim', 'goldDim'] },
  R6: { windows: ['goldDim', 'dim'] }
};
const HOUSES = [];
HOUSE_LEFT.forEach((seg, i) => HOUSES.push(makeHouse(-1, seg, i, HOUSE_SPECIAL['L' + i])));
HOUSE_RIGHT.forEach((seg, i) => HOUSES.push(makeHouse(1, seg, i, HOUSE_SPECIAL['R' + i])));
HOUSES.sort((a, b) => b.mid - a.mid);

const LAMPS = [8.6, 16.2, 24.0, 32.0, 40.0, 48.0].map((z, i) => {
  const side = i % 2 === 0 ? -1 : 1;
  return { side, x: side * 2.95, z, headX: side * 1.95, headY: 2.66, light: 'gold', rgb: PALETTE.gold, rgbCore: PALETTE.goldCore };
});
const SIGNS = [{ x: 2.96, headX: 2.12, z: 8.45, headY: 2.12, rgb: PALETTE.green, rgbCore: PALETTE.greenCore }];

const PORCH_LIGHTS = [];
for (const h of HOUSES) {
  if (!h.porch) continue;
  PORCH_LIGHTS.push({
    x: h.side * 4.25 - h.side * 0.07, y: 2.13, z: h.porch.z, side: h.side,
    rgb: h.porch.rgb, light: h.porch.light
  });
}

function buildLampTris(l) {
  const T = [];
  const pole = C('#4f6f63'), cap = C('#2f4a40');
  addBox(T, l.x, 0.14, l.z, 0.24, 0.28, 0.24, cap);
  addBox(T, l.x, 1.50, l.z, 0.11, 2.95, 0.11, pole);
  addBox(T, l.x, 2.98, l.z, 0.17, 0.07, 0.17, cap);
  addBeam(T, [l.x, 2.955, l.z], [l.headX, 2.955, l.z], 0.09, 0.09, pole);
  addBeam(T, [l.headX, 2.955, l.z], [l.headX, 2.86, l.z], 0.055, 0.055, cap);
  addBox(T, l.headX, 2.855, l.z, 0.46, 0.08, 0.46, cap);
  addBox(T, l.headX, 2.66, l.z, 0.32, 0.34, 0.32, l.rgbCore, { emissive: true });
  addBox(T, l.headX, 2.465, l.z, 0.40, 0.07, 0.40, cap);
  // slim corner posts around the lantern so it reads as a lantern, not a cube light
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    addBox(T, l.headX + sx * 0.17, 2.66, l.z + sz * 0.17, 0.05, 0.36, 0.05, cap);
  }
  return T;
}
function buildSignTris(s) {
  const T = [];
  const pole = C('#274038'), dark = C('#16352b');
  addBox(T, s.x, 0.10, s.z, 0.18, 0.20, 0.18, C('#1c2d28'));
  addBox(T, s.x, 1.34, s.z, 0.065, 2.68, 0.065, pole);
  addBeam(T, [s.x, 2.64, s.z], [s.headX, 2.64, s.z], 0.055, 0.055, pole);
  addBeam(T, [s.headX, 2.64, s.z], [s.headX, 2.48, s.z], 0.035, 0.035, pole);
  // green pharmacy cross, hanging over the sidewalk
  addBox(T, s.headX, s.headY, s.z + 0.005, 0.25, 0.72, 0.055, dark);
  addBox(T, s.headX, s.headY, s.z + 0.005, 0.70, 0.25, 0.055, dark);
  addBox(T, s.headX, s.headY, s.z - 0.035, 0.16, 0.62, 0.045, s.rgbCore, { emissive: true });
  addBox(T, s.headX, s.headY, s.z - 0.035, 0.60, 0.16, 0.045, s.rgbCore, { emissive: true });
  return T;
}
const LAMP_TRIS = LAMPS.map(buildLampTris);
const SIGN_TRIS = SIGNS.map(buildSignTris);

const GROUND_POOLS = [];
for (const l of LAMPS) {
  GROUND_POOLS.push({ kind: 'lamp', x: l.headX * 0.5, z: l.z - 0.6, rx: 2.25, rz: 2.05, rgb: PALETTE.gold, a: 0.34 });
  GROUND_POOLS.push({ kind: 'lamp', x: l.headX * 0.42, z: l.z - 2.0, rx: 0.6, rz: 1.55, rgb: PALETTE.gold, a: 0.28 });
}
for (const s of SIGNS) {
  GROUND_POOLS.push({ kind: 'sign', x: 0.9, z: s.z - 0.3, rx: 1.95, rz: 1.85, rgb: PALETTE.green, a: 0.30 });
  GROUND_POOLS.push({ kind: 'sign', x: s.headX * 0.9, z: s.z - 1.8, rx: 0.55, rz: 1.45, rgb: PALETTE.green, a: 0.26 });
}
for (const p of PORCH_LIGHTS) {
  GROUND_POOLS.push({ kind: 'porch', x: p.side * 3.3, z: p.z - 0.6, rx: 1.55, rz: 1.55, rgb: p.rgb, a: 0.18 });
}

const PUDDLES = [
  { x: -1.25, z: 2.6, rx: 0.76, rz: 0.36 }, { x: 1.05, z: 4.7, rx: 0.62, rz: 0.30 },
  { x: -0.45, z: 8.1, rx: 0.92, rz: 0.42 }, { x: 1.55, z: 10.2, rx: 0.60, rz: 0.28 },
  { x: -1.40, z: 12.1, rx: 0.72, rz: 0.32 }, { x: 0.72, z: 1.35, rx: 0.52, rz: 0.23 },
  { x: 0.20, z: 6.6, rx: 0.66, rz: 0.30 }, { x: -1.70, z: 15.2, rx: 0.64, rz: 0.28 }
];
const WET_STREAKS = [];
(() => {
  let s = 987654321;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < 140; i++) {
    const z = -3 + rnd() * 58, x = -2.45 + rnd() * 4.9;
    WET_STREAKS.push({ x, z, len: 0.25 + rnd() * 1.15, w: 0.035 + rnd() * 0.085, col: i % 5 === 0 ? '#3a3220' : (i % 3 === 0 ? '#263b33' : '#1b2e27') });
  }
})();

function drawGround(bctx, cam, pz) {
  const zN = pz - 3.2, zF = pz + 90;
  // lots and distant ground
  fillPoly(bctx, cam, [[-14, 0, zN], [14, 0, zN], [14, 0, zF], [-14, 0, zF]], '#030908');
  fillPoly(bctx, cam, [[4.15, 0.10, zN], [14, 0.10, zN], [14, 0.10, zF], [4.15, 0.10, zF]], '#040b09');
  fillPoly(bctx, cam, [[-14, 0.10, zN], [-4.15, 0.10, zN], [-4.15, 0.10, zF], [-14, 0.10, zF]], '#040b09');
  // dark, wet asphalt
  fillPoly(bctx, cam, [[-2.7, 0.001, zN], [2.7, 0.001, zN], [2.7, 0.001, zF], [-2.7, 0.001, zF]], '#0d1a17');
  // wet streaks in the road plane
  for (const w of WET_STREAKS) {
    if (w.z + w.len < zN || w.z > pz + 42) continue;
    groundQuad(bctx, cam, w.x - w.w * 0.5, w.x + w.w * 0.5, w.z, w.z + w.len, 0.004, w.col);
  }
  // lane dashes down the middle
  const step = 5.0;
  let z0 = Math.floor((pz - 5) / step) * step;
  for (let z = z0; z < pz + 55; z += step) {
        if (z + 1.95 > zN) groundQuad(bctx, cam, -0.07, 0.07, z, z + 1.95, 0.005, '#8a763a');
  }
  // faded crosswalk further up the block
  if (pz < 22) {
    for (let i = 0; i < 7; i++) {
      const x0 = -2.25 + i * 0.70;
      groundQuad(bctx, cam, x0, x0 + 0.36, 13.4, 15.0, 0.005, '#30433c');
    }
  }
  // puddles: dark holes with a wet sheen
  for (const p of PUDDLES) {
    if (p.z < zN - 1 || p.z > pz + 40) continue;
    groundEllipse(bctx, cam, p.x, p.z, p.rx, p.rz, '#040c0c', 0.007);
    groundEllipse(bctx, cam, p.x + 0.07, p.z - 0.02, p.rx * 0.55, p.rz * 0.34, '#334a42', 0.009);
  }
  // gutters and curbs
  groundQuad(bctx, cam, -2.64, -2.50, zN, zF, 0.006, '#1f342d');
  groundQuad(bctx, cam, 2.50, 2.64, zN, zF, 0.006, '#1f342d');
  for (const side of [-1, 1]) {
    const xc = side * 2.7;
    fillPoly(bctx, cam, [[xc, 0, zN], [xc, 0.10, zN], [xc, 0.10, zF], [xc, 0, zF]], '#2a433a');
    fillPoly(bctx, cam, [[xc, 0.10, zN], [side * 4.15, 0.10, zN], [side * 4.15, 0.10, zF], [xc, 0.10, zF]], '#13231e');
    const ex0 = Math.min(xc, xc + side * 0.12), ex1 = Math.max(xc, xc + side * 0.12);
    groundQuad(bctx, cam, ex0, ex1, zN, zF, 0.105, '#3f5f52');
  }
}

function drawPools(bctx, cam, pz) {
  for (const p of GROUND_POOLS) {
    const far = p.kind === 'porch' ? 16 : 18;
    if (p.z > pz + far || p.z < pz - 8) continue;
    const att = clamp(1 - Math.max(0, p.z - pz - 9) / 14, 0.35, 1);
    addGroundGlow(bctx, cam, p.x, p.z, p.rx, p.rz, p.rgb, p.a * att);
  }
}

function fadeFarGround(bctx, cols, rows) {
  const y1 = rows * 0.34;
  const g = bctx.createLinearGradient(0, rows * 0.03, 0, y1);
  g.addColorStop(0, 'rgba(1,4,4,1)');
  g.addColorStop(0.42, 'rgba(1,4,4,0.84)');
  g.addColorStop(1, 'rgba(1,4,4,0)');
  bctx.save();
  bctx.globalCompositeOperation = 'source-over';
  bctx.fillStyle = g;
  bctx.fillRect(0, 0, cols, y1);
  bctx.restore();
}

function drawHouse(bctx, cam, h) {
  const depth = cam.depth([h.side * 5.9, 1.7, h.mid]);
  if (depth < 2.0 || depth > 62) return;
  const fx = h.side * 4.25, bx = h.side * 8.70;
  const eaveX = h.side * 4.02, ridgeX = h.side * 6.25;
  const z0 = h.z0, z1 = h.z1, hh = h.h, ridgeY = hh + h.rise;
  const trim = '#2c453b', trimHi = '#3a594d', frame = '#1c2e28';
  // near end wall, facing the camera
  if (!fillPoly(bctx, cam, [[fx, 0, z0], [bx, 0, z0], [bx, hh, z0], [fx, hh, z0]], h.sideCol)) return;
  // gable end
  fillPoly(bctx, cam, [[fx, hh, z0], [bx, hh, z0], [ridgeX, ridgeY, z0]], h.gableCol);
  // street-facing wall
  fillPoly(bctx, cam, [[fx, 0, z0], [fx, 0, z1], [fx, hh, z1], [fx, hh, z0]], h.wall);
  // road-side roof slope
  fillPoly(bctx, cam, [[eaveX, hh - 0.05, z0 - 0.22], [ridgeX, ridgeY, z0 - 0.22], [ridgeX, ridgeY, z1 + 0.22], [eaveX, hh - 0.05, z1 + 0.22]], h.roof);
  // bright roof edges and corner boards make the houses read as structures
  fillPoly(bctx, cam, [[eaveX, hh - 0.05, z0 - 0.22], [eaveX - h.side * 0.16, hh - 0.02, z0 - 0.22], [eaveX - h.side * 0.16, hh - 0.02, z1 + 0.22], [eaveX, hh - 0.05, z1 + 0.22]], trimHi);
  fillPoly(bctx, cam, [[ridgeX, ridgeY, z0 - 0.22], [ridgeX - h.side * 0.12, ridgeY, z0 - 0.22], [ridgeX - h.side * 0.12, ridgeY, z1 + 0.22], [ridgeX, ridgeY, z1 + 0.22]], trimHi);
  const tx = fx - h.side * 0.02;
  fillPoly(bctx, cam, [[tx, 0, z0], [tx, hh, z0], [tx, hh, z0 + 0.10], [tx, 0, z0 + 0.10]], trim);
  fillPoly(bctx, cam, [[tx, 0, z1 - 0.10], [tx, hh, z1 - 0.10], [tx, hh, z1], [tx, 0, z1]], trim);
  fillPoly(bctx, cam, [[tx, hh - 0.20, z0], [tx, hh - 0.06, z0], [tx, hh - 0.06, z1], [tx, hh - 0.20, z1]], trim);
  // door, frame, knob, and a small porch roof with posts
  if (h.porch) {
    const dz = h.porch.z, dx = fx - h.side * 0.035;
    fillPoly(bctx, cam, [[dx, 0.06, dz - 0.42], [dx, 2.02, dz - 0.42], [dx, 2.02, dz + 0.42], [dx, 0.06, dz + 0.42]], '#2a1c16');
    fillPoly(bctx, cam, [[dx - h.side * 0.012, 0.06, dz - 0.48], [dx - h.side * 0.012, 2.10, dz - 0.48], [dx - h.side * 0.012, 2.10, dz - 0.42], [dx - h.side * 0.012, 0.06, dz - 0.42]], trim);
    fillPoly(bctx, cam, [[dx - h.side * 0.012, 0.06, dz + 0.42], [dx - h.side * 0.012, 2.10, dz + 0.42], [dx - h.side * 0.012, 2.10, dz + 0.48], [dx - h.side * 0.012, 0.06, dz + 0.48]], trim);
    fillPoly(bctx, cam, [[dx - h.side * 0.012, 2.02, dz - 0.48], [dx - h.side * 0.012, 2.10, dz - 0.48], [dx - h.side * 0.012, 2.10, dz + 0.48], [dx - h.side * 0.012, 2.02, dz + 0.48]], trim);
    fillPoly(bctx, cam, [[dx - h.side * 0.02, 0.95, dz + 0.26], [dx - h.side * 0.02, 1.02, dz + 0.26], [dx - h.side * 0.02, 1.02, dz + 0.32], [dx - h.side * 0.02, 0.95, dz + 0.32]], '#e6b45a');
    const ax = fx - h.side * 0.62, ay = 2.62, wy = 2.92;
    fillPoly(bctx, cam, [[ax, ay, dz - 0.68], [fx, wy, dz - 0.68], [fx, wy, dz + 0.68], [ax, ay, dz + 0.68]], h.roof);
    fillPoly(bctx, cam, [[ax, ay, dz - 0.68], [ax - h.side * 0.05, ay, dz - 0.68], [ax - h.side * 0.05, ay, dz + 0.68], [ax, ay, dz + 0.68]], trimHi);
    for (const pz of [dz - 0.60, dz + 0.60]) {
      fillPoly(bctx, cam, [[ax, 0.10, pz - 0.035], [ax, ay, pz - 0.035], [ax, ay, pz + 0.035], [ax, 0.10, pz + 0.035]], trim);
      fillPoly(bctx, cam, [[ax, 0.10, pz - 0.035], [ax - h.side * 0.07, 0.10, pz - 0.035], [ax - h.side * 0.07, ay, pz - 0.035], [ax, ay, pz - 0.035]], trimHi);
    }
  }
  // windows: a frame, a pane, and mullions on the lit ones
  for (const w of h.windows) {
    const wx = fx - h.side * 0.04;
    if (w.lit) fillPoly(bctx, cam, [[wx, w.y0 - 0.07, w.z0 - 0.07], [wx, w.y1 + 0.07, w.z0 - 0.07], [wx, w.y1 + 0.07, w.z1 + 0.07], [wx, w.y0 - 0.07, w.z1 + 0.07]], '#6b5a3a');
    const px = wx - h.side * 0.012;
    if (!fillPoly(bctx, cam, [[px, w.y0, w.z0], [px, w.y1, w.z0], [px, w.y1, w.z1], [px, w.y0, w.z1]], w.col)) continue;
    if (w.lit) {
      const dark = w.kind === 'green' ? '#173a2b' : '#3a2c1b';
      fillPoly(bctx, cam, [[px - h.side * 0.004, w.y0, w.zc - 0.028], [px - h.side * 0.004, w.y1, w.zc - 0.028], [px - h.side * 0.004, w.y1, w.zc + 0.028], [px - h.side * 0.004, w.y0, w.zc + 0.028]], dark);
      fillPoly(bctx, cam, [[px - h.side * 0.006, w.y0 + 0.43, w.z0], [px - h.side * 0.006, w.y0 + 0.50, w.z0], [px - h.side * 0.006, w.y0 + 0.50, w.z1], [px - h.side * 0.006, w.y0 + 0.43, w.z1]], dark);
      addGlowAt(bctx, cam, [fx - h.side * 0.12, (w.y0 + w.y1) / 2, w.zc], 0.24, w.rgb, w.glow * 0.4 + 0.015);
    }
  }
  // porch light: the gold and green pools of light on the block
  if (h.porch) {
    const p = PORCH_LIGHTS.find(q => q.side === h.side && q.z === h.porch.z);
    if (p) {
      const px = p.x, py = p.y, pz = p.z;
      fillPoly(bctx, cam, [[px, py - 0.11, pz - 0.095], [px, py + 0.11, pz - 0.095], [px, py + 0.11, pz + 0.095], [px, py - 0.11, pz + 0.095]], rgbCss(PALETTE.goldCore));
      addGlowAt(bctx, cam, [px - h.side * 0.08, py, pz], 0.42, p.rgb, 0.56);
      addGlowAt(bctx, cam, [px - h.side * 0.08, py, pz], 0.18, PALETTE.goldCore, 0.48);
    }
  }
}

function drawLampItem(bctx, cam, i) {
  const l = LAMPS[i];
  drawBufferTris(bctx, cam, LAMP_TRIS[i], { ambient: 0.56, key: 0.34, fill: 0.16, rim: 0.32 });
  const hp = [l.headX, l.headY, l.z];
  addGlowAt(bctx, cam, hp, 0.66, l.rgb, 0.82);
  addGlowAt(bctx, cam, hp, 0.28, l.rgbCore, 0.56);
}
function drawSignItem(bctx, cam, i) {
  const s = SIGNS[i];
  drawBufferTris(bctx, cam, SIGN_TRIS[i], { ambient: 0.56, key: 0.34, fill: 0.16, rim: 0.32 });
  addGlowAt(bctx, cam, [s.headX, s.headY, s.z - 0.04], 0.66, s.rgb, 0.72);
  addGlowAt(bctx, cam, [s.headX, s.headY, s.z - 0.06], 0.26, s.rgbCore, 0.5);
}

function drawShadows(bctx, cam, game, t) {
  // nurse
  groundEllipse(bctx, cam, game.px - 0.05, game.pz - 0.04, 0.36, 0.46, 'rgba(1,4,4,0.62)', 0.0164);
  for (const z of game.zombies) {
    const s = z.scale || 1;
    if (z.state === 'alive') {
      groundEllipse(bctx, cam, z.x, z.z, 0.38 * s, 0.48 * s, 'rgba(1,4,4,0.56)', 0.0162);
    } else {
      const f = z.fall || 0;
      const fx = Math.sin(z.yaw || 0), fz = Math.cos(z.yaw || 0);
      groundEllipse(bctx, cam, z.x - fx * 0.72 * f * s, z.z - fz * 0.72 * f * s, 0.42 * s, (0.50 + 0.55 * f) * s, 'rgba(1,4,4,0.58)', 0.0163);
    }
  }
}

/* =====================================================================
   9. GAME FRAME ASSEMBLY (static + actors + effects)
   ===================================================================== */
const FOV_GAME = 44 * PI / 180;
function makeGameCam(game) {
  const t = game.t, sh = game.shake;
  const sx = (Math.sin(t * 131) * 0.65 + Math.sin(t * 277 + 1.3) * 0.35) * sh;
  const sy = (Math.cos(t * 109 + 0.6) * 0.65 + Math.sin(t * 251 + 2.1) * 0.35) * sh;
  const pos = [game.px * 0.82 + sx, 3.25 + sy * 0.6, game.pz - 4.9];
  const target = [game.px * 0.92 + sx * 0.5, 1.0 + sy * 0.35, game.pz + 1.95];
  return makeCam(pos, target, FOV_GAME, game.view.W / game.view.H, game.view.cols, game.view.rows);
}

function drawNurseScene(bctx, cam, game) {
  const pose = { kick: game.gunKickValue(), batAngle: game.batAngleValue() };
  const local = buildNurseLocal(pose);
  const tris = transformNurse(local, game.px, game.pz, game.yaw, NURSE_SCALE);
  drawBufferTris(bctx, cam, tris, { ambient: 0.39, key: 0.65, fill: 0.12, rim: 0.28 });
  addGlowAt(bctx, cam, [game.px, 1.05, game.pz], 0.95, [110, 180, 220], 0.10);
  const badge = nurseLocalToWorld(game.px, game.pz, game.yaw, NURSE_BADGE_LOCAL);
  addGlowAt(bctx, cam, badge, 0.13, [255, 245, 202], 0.95);
  addGlowAt(bctx, cam, badge, 0.24, [255, 224, 150], 0.3);
}

function drawZombieScene(bctx, cam, z, t) {
  const tris = buildZombieTris(z, t);
  const flash = z.flash > 0 ? clamp(z.flash / 0.16, 0, 1) : 0;
  const deadDim = z.state === 'dead' ? 0.82 : 1;
  drawBufferTris(bctx, cam, tris, { ambient: 0.35, key: 0.6, fill: 0.1, rim: 0.24, flash: flash * 0.88, dim: deadDim });
  if (flash > 0) {
    addGlowAt(bctx, cam, [z.x, 1.02 * (z.scale || 1), z.z], 0.7, PALETTE.flashHot, 0.56 * flash);
  } else if (z.state === 'alive') {
    addGlowAt(bctx, cam, [z.x, 1.12 * (z.scale || 1), z.z], 0.62, PALETTE.green, 0.17);
    const eyeL = zombieHeadWorld(z, 0.26, 1.56);
    addGlowAt(bctx, cam, eyeL, 0.22, PALETTE.greenCore, 0.48);
  }
}

/* =====================================================================
   10. SOUND (WEBAUDIO ONLY, NO FILES) + SMALL SOUND HELPERS
   ===================================================================== */
const sfx = { ctx: null, master: null, noiseBuf: null, counts: { gun: 0, bat: 0 } };
function unlockAudio() {
  try {
    if (!sfx.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      sfx.ctx = new AC();
      sfx.master = sfx.ctx.createGain();
      sfx.master.gain.value = 0.56;
      sfx.master.connect(sfx.ctx.destination);
    }
    if (sfx.ctx.state === 'suspended') {
      const p = sfx.ctx.resume();
      if (p && p.catch) p.catch(() => {});
    }
    return sfx.ctx;
  } catch (e) { return null; }
}
function getNoise(ctx) {
  if (sfx.noiseBuf) return sfx.noiseBuf;
  const len = Math.floor(ctx.sampleRate * 1.0);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let s = 123456789;
  for (let i = 0; i < len; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    d[i] = s / 2147483648 - 1;
  }
  sfx.noiseBuf = buf;
  return buf;
}
function connectChain(nodes) {
  for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
}
function playGunshot() {
  sfx.counts.gun++;
  try {
    const ctx = unlockAudio();
    if (!ctx) return;
    const t = ctx.currentTime + 0.004;
    const out = ctx.createGain();
    out.gain.value = 0.72;
    out.connect(sfx.master);

    const n = ctx.createBufferSource(); n.buffer = getNoise(ctx);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.7;
    bp.frequency.setValueAtTime(2100, t); bp.frequency.exponentialRampToValueAtTime(420, t + 0.17);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t); ng.gain.exponentialRampToValueAtTime(0.82, t + 0.006); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.19);
    connectChain([n, bp, ng, out]);
    n.start(t, 0.05, 0.24);

    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(185, t); o.frequency.exponentialRampToValueAtTime(44, t + 0.17);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.86, t + 0.008); og.gain.exponentialRampToValueAtTime(0.001, t + 0.21);
    connectChain([o, og, out]);
    o.start(t); o.stop(t + 0.24);

    const c = ctx.createOscillator(); c.type = 'square';
    c.frequency.setValueAtTime(1350, t); c.frequency.exponentialRampToValueAtTime(230, t + 0.045);
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.2, t); cg.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
    connectChain([c, cg, out]);
    c.start(t); c.stop(t + 0.07);

    setTimeout(() => { try { out.disconnect(); } catch (e) {} }, 650);
  } catch (e) { /* sound must never block play */ }
}
function playBatWhack() {
  sfx.counts.bat++;
  try {
    const ctx = unlockAudio();
    if (!ctx) return;
    const t = ctx.currentTime + 0.003;
    const out = ctx.createGain();
    out.gain.value = 0.78;
    out.connect(sfx.master);

    const n = ctx.createBufferSource(); n.buffer = getNoise(ctx);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.9;
    bp.frequency.setValueAtTime(950, t); bp.frequency.exponentialRampToValueAtTime(240, t + 0.09);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t); ng.gain.exponentialRampToValueAtTime(0.72, t + 0.005); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.105);
    connectChain([n, bp, ng, out]);
    n.start(t, 0.12, 0.14);

    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(158, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.13);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.92, t + 0.006); og.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    connectChain([o, og, out]);
    o.start(t); o.stop(t + 0.18);

    const k = ctx.createOscillator(); k.type = 'triangle';
    k.frequency.setValueAtTime(430, t); k.frequency.exponentialRampToValueAtTime(130, t + 0.055);
    const kg = ctx.createGain();
    kg.gain.setValueAtTime(0.28, t); kg.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    connectChain([k, kg, out]);
    k.start(t); k.stop(t + 0.085);

    setTimeout(() => { try { out.disconnect(); } catch (e) {} }, 600);
  } catch (e) { /* sound must never block play */ }
}

/* =====================================================================
   11. GAME STATE
   ===================================================================== */
const sceneCanvas = document.getElementById('scene');
const stageEl = document.getElementById('stage');
const shelfEl = document.getElementById('shelf');
const angleGrid = document.getElementById('angleGrid');
const weaponName = document.getElementById('weaponName');
const hudMain = document.getElementById('hudMain');
const hudSub = document.getElementById('hudSub');
const hudCount = document.getElementById('hudCount');
const stickEl = document.getElementById('stick');
const knobEl = document.getElementById('knob');
const btnBat = document.getElementById('btnBat');
const btnGun = document.getElementById('btnGun');

const BAT_DUR = 0.42, BAT_IMPACT = 0.40, BAT_RANGE = 3.75, BAT_COS = Math.cos(110 * PI / 180);
const GUN_DUR = 0.20, GUN_COOLDOWN = 0.27, GUN_FLASH = 0.115, GUN_TRACER = 0.125, GUN_RANGE = 15, GUN_COS = Math.cos(85 * PI / 180);

const game = {
  t: 0, paused: false, view: null,
  px: 0, pz: 0, vx: 0, vz: 0, yaw: 0, yawTarget: 0, faceLock: 0,
  stickX: 0, stickY: 0,
  keys: { up: false, down: false, left: false, right: false },
  weapon: 'BAT',
  shake: 0,
  batT: 0, batHitDone: true, batTarget: null,
  gunCool: 0, gunRecoil: 0, gunFlash: 0, gunTracer: 0, gunSeed: 0, gunMuzzle: null, gunEnd: null,
  zombies: [],
  gunKickValue() {
    if (this.gunRecoil <= 0) return 0;
    const p = clamp(1 - this.gunRecoil / GUN_DUR, 0, 1);
    return Math.min(1, p * 5) * (1 - p);
  },
  batAngleValue() {
    if (this.batT <= 0) return 0;
    const p = clamp(1 - this.batT / BAT_DUR, 0, 1);
    if (p < 0.22) return easeOutCubic(p / 0.22) * 1.15;
    if (p < 0.58) return 1.15 - 3.0 * easeInOutCubic((p - 0.22) / 0.36);
    return -1.85 + 1.85 * easeInOutCubic((p - 0.58) / 0.42);
  }
};

function makeZombie(id, x, z, seed, over) {
  return Object.assign({
    id, x, z, seed, state: 'alive', hitT: 0, flash: 0, fall: 0, yaw: 0, yawLocked: 0,
    knockX: 0, knockZ: 0, knockSpeed: 0, hitKind: '', scale: 1, reach: 1,
    skin: '#a6c48c', skinDk: '#7f9e68', shirt: '#6d8a63', shirtDk: '#4f6648', pants: '#4a565c', hair: '#3a4034'
  }, over || {});
}
game.zombies = [
  makeZombie(0, 0.55, 3.05, 1, { shirt: '#6d8a63', shirtDk: '#4f6648', pants: '#4a565c', scale: 1.12, reach: 1.05 }),
  makeZombie(1, -1.05, 5.20, 2, { shirt: '#8a6f5c', shirtDk: '#66503f', pants: '#444d53', scale: 1.12, reach: 1.00, skin: '#a9c08f', skinDk: '#82996a' }),
  makeZombie(2, 1.15, 7.60, 3, { shirt: '#6a7f92', shirtDk: '#4d5f6e', pants: '#48524a', scale: 1.10, reach: 1.12, skin: '#b0c99a', skinDk: '#88a172' })
];
for (const z of game.zombies) z.yaw = Math.atan2(-z.x, -z.z);

function aliveCount() {
  let n = 0;
  for (const z of game.zombies) if (z.state === 'alive') n++;
  return n;
}
function updateHud() {
  const n = aliveCount();
  hudCount.textContent = n > 0 ? (n + ' INFECTED') : 'STREET CLEAR';
  hudSub.classList.toggle('clear', n === 0);
}
function setWeapon(w) {
  if (game.weapon === w) return;
  game.weapon = w;
  hudMain.dataset.weapon = w;
  weaponName.textContent = w;
  hudMain.classList.remove('tick');
  void hudMain.offsetWidth;
  hudMain.classList.add('tick');
}

function wrapAngle(a) {
  a = (a + PI) % TAU;
  if (a < 0) a += TAU;
  return a - PI;
}
function angleDiff(a, b) {
  let d = (a - b + PI) % TAU;
  if (d < 0) d += TAU;
  return d - PI;
}

function nearestZombieInFront(range, coneCos) {
  let best = null, bestD = Infinity;
  const fx = Math.sin(game.yaw), fz = Math.cos(game.yaw);
  for (const z of game.zombies) {
    if (z.state !== 'alive') continue;
    const dx = z.x - game.px, dz = z.z - game.pz;
    const d = Math.hypot(dx, dz);
    if (d > range) continue;
    const dot = (dx * fx + dz * fz) / (d || 1);
    if (dot < coneCos) continue;
    if (d < bestD) { bestD = d; best = z; }
  }
  return best;
}

function swingBat() {
  if (game.batT > 0) return false;
  setWeapon('BAT');
  const target = nearestZombieInFront(BAT_RANGE, BAT_COS);
  if (target) {
    const dx = target.x - game.px, dz = target.z - game.pz;
    game.yaw = Math.atan2(dx, dz);
    game.yawTarget = game.yaw;
    game.faceLock = 0.46;
  }
  game.batT = BAT_DUR;
  game.batHitDone = false;
  game.batTarget = target;
  return true;
}

function hitZombie(z, dx, dz, kind) {
  if (z.state !== 'alive') return;
  z.state = 'dying';
  z.hitT = 0;
  z.flash = 0.16;
  z.fall = 0;
  z.knockX = dx; z.knockZ = dz;
  z.knockSpeed = kind === 'bat' ? 7.2 : 3.4;
  z.hitKind = kind;
  z.yawLocked = z.yaw;
  updateHud();
}

function fireGun() {
  if (game.gunCool > 0) return false;
  setWeapon('GUN');
  const target = nearestZombieInFront(GUN_RANGE, GUN_COS);
  if (target) {
    const dx = target.x - game.px, dz = target.z - game.pz;
    game.yaw = Math.atan2(dx, dz);
    game.yawTarget = game.yaw;
    game.faceLock = 0.30;
  }
  const fx = Math.sin(game.yaw), fz = Math.cos(game.yaw);
  const muzzle = nurseLocalToWorld(game.px, game.pz, game.yaw, NURSE_MUZZLE_LOCAL);
  const end = target
    ? [target.x, 1.0 * (target.scale || 1), target.z]
    : [muzzle[0] + fx * 9, 0.92, muzzle[2] + fz * 9];
  game.gunCool = GUN_COOLDOWN;
  game.gunRecoil = GUN_DUR;
  game.gunFlash = GUN_FLASH;
  game.gunTracer = GUN_TRACER;
  game.gunSeed = Math.random() * TAU;
  game.gunMuzzle = muzzle;
  game.gunEnd = end;
  game.shake = Math.max(game.shake, 0.085);
  // a little physical push back into her stance
  game.px = clamp(game.px - fx * 0.03, -2.12, 2.12);
  game.pz = clamp(game.pz - fz * 0.03, -3.5, 25.5);
  playGunshot();
  if (target) hitZombie(target, fx, fz, 'gun');
  return true;
}

function updateGame(dt) {
  game.t += dt;

  // movement from stick and desktop keys
  let ix = game.stickX + (game.keys.right ? 1 : 0) - (game.keys.left ? 1 : 0);
  let iz = -game.stickY + (game.keys.up ? 1 : 0) - (game.keys.down ? 1 : 0);
  const il = Math.hypot(ix, iz);
  if (il > 1) { ix /= il; iz /= il; }
  const moving = Math.hypot(ix, iz) > 0.05;
  const tvx = ix * 2.55, tvz = iz * 2.55;
  const accel = 1 - Math.exp(-(moving ? 11 : 15) * dt);
  game.vx += (tvx - game.vx) * accel;
  game.vz += (tvz - game.vz) * accel;
  game.px += game.vx * dt;
  game.pz += game.vz * dt;
  const RX = 2.12, ZMIN = -3.5, ZMAX = 25.5;
  if (game.px < -RX) { game.px = -RX; game.vx *= 0.2; }
  if (game.px > RX) { game.px = RX; game.vx *= 0.2; }
  if (game.pz < ZMIN) { game.pz = ZMIN; game.vz *= 0.2; }
  if (game.pz > ZMAX) { game.pz = ZMAX; game.vz *= 0.2; }

  // facing: movement turns her unless an attack is steering her
  if (game.faceLock > 0) game.faceLock -= dt;
  if (game.faceLock <= 0 && moving) {
    const ty = Math.atan2(game.vx, game.vz);
    game.yaw += angleDiff(ty, game.yaw) * Math.min(1, 1 - Math.exp(-13 * dt));
  }
  game.yaw = wrapAngle(game.yaw);

  // bat swing timer and hit at the impact point of the swing
  if (game.batT > 0) {
    game.batT = Math.max(0, game.batT - dt);
    const p = 1 - game.batT / BAT_DUR;
    if (!game.batHitDone && p >= BAT_IMPACT) {
      game.batHitDone = true;
      const target = game.batTarget;
      if (target && target.state === 'alive') {
        const dx = target.x - game.px, dz = target.z - game.pz;
        const l = Math.hypot(dx, dz) || 1;
        hitZombie(target, dx / l, dz / l, 'bat');
        game.shake = Math.max(game.shake, 0.052);
        playBatWhack();
      }
    }
  }

  // gun timers
  if (game.gunCool > 0) game.gunCool = Math.max(0, game.gunCool - dt);
  if (game.gunRecoil > 0) game.gunRecoil = Math.max(0, game.gunRecoil - dt);
  if (game.gunFlash > 0) game.gunFlash = Math.max(0, game.gunFlash - dt);
  if (game.gunTracer > 0) game.gunTracer = Math.max(0, game.gunTracer - dt);

  // screen shake decay
  if (game.shake > 0) {
    game.shake *= Math.exp(-8.5 * dt);
    if (game.shake < 0.0008) game.shake = 0;
  }

  // infected: face her while alive, then flash, get knocked back, and fall
  for (const z of game.zombies) {
    if (z.state === 'alive') {
      const ty = Math.atan2(game.px - z.x, game.pz - z.z);
      z.yaw = wrapAngle(z.yaw + angleDiff(ty, z.yaw) * Math.min(1, 1 - Math.exp(-8 * dt)));
    } else if (z.state === 'dying') {
      z.hitT += dt;
      const dec = Math.exp(-4.2 * z.hitT);
      z.x += z.knockX * z.knockSpeed * dec * dt;
      z.z += z.knockZ * z.knockSpeed * dec * dt;
      z.yaw = z.yawLocked;
      z.flash = Math.max(0, 0.16 - z.hitT);
      z.fall = easeOutCubic(clamp(z.hitT / 0.46, 0, 1));
      if (z.hitT >= 0.82) { z.state = 'dead'; z.fall = 1; z.flash = 0; }
    }
  }
}