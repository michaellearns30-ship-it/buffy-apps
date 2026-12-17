'use strict';

/* =====================================================================
   1. SMALL MATH + COLOR HELPERS
   ===================================================================== */
const PI = Math.PI, TAU = Math.PI * 2;
const clamp = (v, a, b) => v < a ? a : (v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const easeOutCubic = t => 1 - Math.pow(1 - t, 3);
const easeInOutCubic = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const easeOutQuad = t => 1 - (1 - t) * (1 - t);

const vAdd = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const vSub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const vScale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const vDot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vCross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const vLen = a => Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
const vNorm = a => { const l = vLen(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const vMix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function C(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/* =====================================================================
   2. CHARACTER TABLE, MEASURED FROM A MONOSPACE CANVAS
   ===================================================================== */
const FONT_STACK = '"Courier New", "DejaVu Sans Mono", "Liberation Mono", monospace';
const CANVAS_FONT_FAMILY = '"Courier New", "DejaVu Sans Mono", "Liberation Mono", monospace';

const probeCtx = document.createElement('canvas').getContext('2d');
probeCtx.font = '700 100px ' + CANVAS_FONT_FAMILY;
const FONT_ADV = (probeCtx.measureText('M').width / 100) || 0.6;

function buildCharTable() {
  // A compact ramp of glyphs whose ink coverage is measured on a monospace canvas.
  const candidates = [' ', '.', ':', '~', '+', '*', 'x', 'X', '#', '@', 'W', 'M'];
  const c = document.createElement('canvas');
  c.width = 28; c.height = 36;
  const x = c.getContext('2d', { willReadFrequently: true });
  const seen = [];
  for (const ch of candidates) {
    let density = 0;
    if (ch !== ' ') {
      x.clearRect(0, 0, c.width, c.height);
      x.fillStyle = '#ffffff';
      x.font = '700 30px ' + CANVAS_FONT_FAMILY;
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      x.fillText(ch, c.width / 2, c.height / 2 + 1);
      const d = x.getImageData(0, 0, c.width, c.height).data;
      let lit = 0;
      for (let i = 3; i < d.length; i += 4) lit += d[i];
      density = lit / (255 * c.width * c.height);
    }
    seen.push({ ch, d: density });
  }
  seen.sort((a, b) => a.d - b.d || (a.ch === ' ' ? -1 : 1));
  return seen;
}
const CHAR_TABLE = buildCharTable();
const CHAR_COUNT = CHAR_TABLE.length;

/* =====================================================================
   3. LOW-POLY MESH PRIMITIVES
   ===================================================================== */
function pushTri(T, a, b, c, col, extra) {
  const t = { a, b, c, col };
  if (extra) { if (extra.emissive) t.emissive = true; if (extra.dim !== undefined) t.dim = extra.dim; }
  T.push(t);
}
function addQuad(T, p0, p1, p2, p3, col, extra) {
  pushTri(T, p0, p1, p2, col, extra);
  pushTri(T, p0, p2, p3, col, extra);
}
function addTri(T, a, b, c, col, extra) {
  pushTri(T, a, b, c, col, extra);
}
function addBox(T, cx, cy, cz, w, h, d, col, extra) {
  const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2, z0 = cz - d / 2, z1 = cz + d / 2;
  const p = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
  addQuad(T, p[0], p[3], p[2], p[1], col, extra);
  addQuad(T, p[4], p[5], p[6], p[7], col, extra);
  addQuad(T, p[0], p[1], p[5], p[4], col, extra);
  addQuad(T, p[3], p[7], p[6], p[2], col, extra);
  addQuad(T, p[0], p[4], p[7], p[3], col, extra);
  addQuad(T, p[1], p[2], p[6], p[5], col, extra);
}
function addBeam(T, p1, p2, w, d, col, extra) {
  const axis = vNorm(vSub(p2, p1));
  const hint = Math.abs(axis[2]) < 0.88 ? [0, 0, 1] : [0, 1, 0];
  const u = vNorm(vCross(axis, hint));
  const v = vNorm(vCross(axis, u));
  const hw = w / 2, hd = d / 2;
  const mk = (p, su, sv) => [
    p[0] + u[0] * hw * su + v[0] * hd * sv,
    p[1] + u[1] * hw * su + v[1] * hd * sv,
    p[2] + u[2] * hw * su + v[2] * hd * sv
  ];
  const a = [mk(p1, -1, -1), mk(p1, 1, -1), mk(p1, 1, 1), mk(p1, -1, 1)];
  const b = [mk(p2, -1, -1), mk(p2, 1, -1), mk(p2, 1, 1), mk(p2, -1, 1)];
  addQuad(T, a[0], a[1], b[1], b[0], col, extra);
  addQuad(T, a[1], a[2], b[2], b[1], col, extra);
  addQuad(T, a[2], a[3], b[3], b[2], col, extra);
  addQuad(T, a[3], a[0], b[0], b[3], col, extra);
  addQuad(T, a[3], a[2], a[1], a[0], col, extra);
  addQuad(T, b[0], b[1], b[2], b[3], col, extra);
}
function addLimb(T, p1, p2, r1, r2, sides, col, extra) {
  const axis = vNorm(vSub(p2, p1));
  const ref = Math.abs(axis[1]) < 0.88 ? [0, 1, 0] : [1, 0, 0];
  const u = vNorm(vCross(axis, ref));
  const v = vNorm(vCross(axis, u));
  const ring = (p, r) => {
    const out = [];
    for (let j = 0; j < sides; j++) {
      const ang = TAU * j / sides + PI / sides;
      const c = Math.cos(ang) * r, s = Math.sin(ang) * r;
      out.push([p[0] + u[0] * c + v[0] * s, p[1] + u[1] * c + v[1] * s, p[2] + u[2] * c + v[2] * s]);
    }
    return out;
  };
  const a = ring(p1, r1), b = ring(p2, r2);
  for (let j = 0; j < sides; j++) {
    const k = (j + 1) % sides;
    addQuad(T, a[j], a[k], b[k], b[j], col, extra);
  }
  for (let j = 1; j < sides - 1; j++) {
    pushTri(T, a[0], a[j + 1], a[j], col, extra);
    pushTri(T, b[0], b[j], b[j + 1], col, extra);
  }
}
function addEllipsoid(T, cx, cy, cz, rx, ry, rz, lon, lat, col, extra) {
  const pt = (i, j) => {
    const phi = PI * i / lat, theta = TAU * j / lon;
    return [cx + rx * Math.sin(phi) * Math.cos(theta), cy + ry * Math.cos(phi), cz + rz * Math.sin(phi) * Math.sin(theta)];
  };
  for (let i = 0; i < lat; i++) {
    for (let j = 0; j < lon; j++) {
      const p00 = pt(i, j), p01 = pt(i, j + 1), p10 = pt(i + 1, j), p11 = pt(i + 1, j + 1);
      if (i === 0) pushTri(T, p00, p11, p10, col, extra);
      else if (i === lat - 1) pushTri(T, p00, p01, p10, col, extra);
      else {
        pushTri(T, p00, p01, p11, col, extra);
        pushTri(T, p00, p11, p10, col, extra);
      }
    }
  }
}
function addLoft(T, rings, sides, col, extra) {
  const rows = rings.map(r => {
    const arr = [];
    for (let j = 0; j < sides; j++) {
      const ang = TAU * j / sides + PI / sides;
      arr.push([(r.x || 0) + r.rx * Math.cos(ang), r.y, (r.z || 0) + r.rz * Math.sin(ang)]);
    }
    return arr;
  });
  for (let i = 0; i < rows.length - 1; i++) {
    for (let j = 0; j < sides; j++) {
      const k = (j + 1) % sides;
      addQuad(T, rows[i][j], rows[i][k], rows[i + 1][k], rows[i + 1][j], col, extra);
    }
  }
  const first = rings[0], last = rings[rings.length - 1];
  const c0 = [first.x || 0, first.y, first.z || 0], c1 = [last.x || 0, last.y, last.z || 0];
  for (let j = 0; j < sides; j++) {
    const k = (j + 1) % sides;
    pushTri(T, c0, rows[0][k], rows[0][j], col, extra);
    pushTri(T, c1, rows[rows.length - 1][j], rows[rows.length - 1][k], col, extra);
  }
}
function mapTris(tris, fn) {
  const out = new Array(tris.length);
  for (let i = 0; i < tris.length; i++) {
    const t = tris[i];
    out[i] = { a: fn(t.a), b: fn(t.b), c: fn(t.c), col: t.col, emissive: t.emissive, dim: t.dim };
  }
  return out;
}
function rotateAroundY(tris, pivot, ang) {
  if (!ang) return;
  const c = Math.cos(ang), s = Math.sin(ang), px = pivot[0], pz = pivot[2];
  for (const t of tris) {
    for (const key of ['a', 'b', 'c']) {
      const p = t[key], dx = p[0] - px, dz = p[2] - pz;
      t[key] = [px + dx * c + dz * s, p[1], pz - dx * s + dz * c];
    }
  }
}

/* =====================================================================
   4. NURSE MODEL (LOCAL SPACE, FACING +Z, HER RIGHT IS +X)
   ===================================================================== */
const NC = {
  hair: C('#464058'), hair2: C('#5a5474'),
  skin: C('#d49a74'), skinDk: C('#ac7556'),
  top: C('#6fc0e8'), top2: C('#59a9d3'),
  pants: C('#569fca'), pants2: C('#4688b2'),
  shoe: C('#eef3ee'), sole: C('#b7c3be'),
  bag: C('#6b5642'), bagDk: C('#4e3c2f'), flap: C('#7d6550'), brass: C('#e6b45a'),
  bat: C('#d9e0e2'), grip: C('#30343b'),
  gun: C('#4f5b67'), gunHi: C('#8b99a6'),
  red: C('#f35443'), badge: C('#fff2c4'), eye: C('#2a1c1b')
};
const NURSE_SCALE = 1.10;
const NURSE_BADGE_LOCAL = [0.0, 1.208, 0.176];
const NURSE_MUZZLE_LOCAL = [-0.235, 1.086, 0.595];

function buildNurseLocal(pose) {
  pose = pose || {};
  const T = [];
  const kick = pose.kick || 0, batAngle = pose.batAngle || 0;
  const gOff = (x, y, z) => [x, y + 0.030 * kick, z - 0.105 * kick];

  // sneakers, soles, scrub pants
  for (const side of [-1, 1]) {
    const x = side * 0.108;
    addBox(T, x, 0.022, 0.070, 0.125, 0.044, 0.300, NC.sole);
    addBox(T, x, 0.072, 0.060, 0.115, 0.105, 0.280, NC.shoe);
    addEllipsoid(T, x, 0.078, 0.185, 0.060, 0.058, 0.088, 6, 3, NC.shoe);
    addBox(T, x, 0.118, 0.018, 0.118, 0.042, 0.13, NC.shoe);
    addLimb(T, [x, 0.115, 0.005], [x * 0.98, 0.505, 0.0], 0.082, 0.094, 6, NC.pants);
    addLimb(T, [x, 0.115, 0.005], [x, 0.180, 0.004], 0.087, 0.089, 6, NC.pants2);
    addLimb(T, [x * 0.98, 0.485, 0.0], [x * 0.94, 0.880, 0.0], 0.096, 0.110, 6, NC.pants);
  }

  // hips and scrub top
  addEllipsoid(T, 0, 0.945, 0.0, 0.205, 0.14, 0.142, 8, 4, NC.pants);
  addLoft(T, [
    { y: 0.925, rx: 0.208, rz: 0.148, z: 0.0 },
    { y: 1.000, rx: 0.188, rz: 0.133, z: 0.0 },
    { y: 1.100, rx: 0.181, rz: 0.135, z: 0.005 },
    { y: 1.200, rx: 0.201, rz: 0.149, z: 0.012 },
    { y: 1.290, rx: 0.224, rz: 0.155, z: 0.012 },
    { y: 1.360, rx: 0.205, rz: 0.120, z: 0.0 },
    { y: 1.405, rx: 0.105, rz: 0.075, z: 0.0 }
  ], 8, NC.top);

  // V-neck scrub opening
  addTri(T, [-0.064, 1.386, 0.104], [0.064, 1.386, 0.104], [0.0, 1.243, 0.166], NC.skinDk);

  // neck, head, face
  addLimb(T, [0, 1.37, 0.0], [0, 1.478, 0.012], 0.052, 0.048, 6, NC.skin);
  addEllipsoid(T, 0, 1.585, 0.018, 0.112, 0.142, 0.116, 8, 5, NC.skin);
  addEllipsoid(T, 0, 1.505, 0.045, 0.078, 0.060, 0.078, 6, 3, NC.skin);
  addLimb(T, [0, 1.560, 0.122], [0, 1.545, 0.176], 0.018, 0.008, 4, NC.skinDk);
  addBox(T, -0.043, 1.605, 0.127, 0.030, 0.016, 0.020, NC.eye);
  addBox(T, 0.043, 1.605, 0.127, 0.030, 0.016, 0.020, NC.eye);

  // dark curly hair, shoulder length
  addEllipsoid(T, 0, 1.692, -0.006, 0.137, 0.082, 0.134, 7, 3, NC.hair);
  addEllipsoid(T, 0, 1.682, 0.062, 0.118, 0.049, 0.068, 7, 3, NC.hair);
  addEllipsoid(T, 0, 1.552, -0.070, 0.146, 0.175, 0.093, 7, 4, NC.hair);
  addEllipsoid(T, -0.116, 1.535, -0.022, 0.060, 0.152, 0.084, 6, 4, NC.hair);
  addEllipsoid(T, 0.116, 1.535, -0.022, 0.060, 0.152, 0.084, 6, 4, NC.hair);
  addEllipsoid(T, -0.123, 1.425, -0.052, 0.062, 0.072, 0.070, 6, 3, NC.hair2);
  addEllipsoid(T, 0.123, 1.422, -0.050, 0.062, 0.075, 0.070, 6, 3, NC.hair);
  addEllipsoid(T, 0.0, 1.405, -0.085, 0.090, 0.058, 0.058, 6, 3, NC.hair2);
  addEllipsoid(T, -0.100, 1.455, 0.025, 0.047, 0.095, 0.050, 6, 3, NC.hair2);
  addEllipsoid(T, 0.100, 1.455, 0.025, 0.047, 0.095, 0.050, 6, 3, NC.hair);
  // two extra curls on the back for a lumpy silhouette
  addEllipsoid(T, -0.085, 1.645, -0.115, 0.060, 0.075, 0.065, 6, 3, NC.hair2);
  addEllipsoid(T, 0.080, 1.580, -0.135, 0.068, 0.085, 0.060, 6, 3, NC.hair);

  // brown crossbody satchel, left hip
  addBox(T, -0.300, 0.935, 0.050, 0.175, 0.280, 0.340, NC.bag);
  addBox(T, -0.395, 1.005, 0.050, 0.032, 0.135, 0.352, NC.flap);
  addBox(T, -0.415, 0.958, 0.050, 0.022, 0.052, 0.075, NC.brass);
  addBox(T, -0.300, 0.797, 0.050, 0.160, 0.025, 0.310, NC.bagDk);
  addBeam(T, [-0.386, 0.86, 0.19], [-0.386, 0.86, 0.23], 0.012, 0.05, NC.bagDk);
  const sTop = [0.205, 1.410, 0.0];
  const frontStrap = [sTop, [0.170, 1.335, 0.142], [-0.020, 1.170, 0.152], [-0.275, 1.062, 0.178]];
  const backStrap = [sTop, [0.165, 1.335, -0.138], [-0.020, 1.170, -0.145], [-0.275, 1.062, -0.105]];
  for (const pts of [frontStrap, backStrap]) {
    for (let i = 0; i < pts.length - 1; i++) addBeam(T, pts[i], pts[i + 1], 0.052, 0.024, NC.bagDk);
  }

  // red lanyard and bright ID badge
  addBeam(T, [-0.060, 1.406, 0.062], [0.0, 1.252, 0.159], 0.018, 0.018, NC.red);
  addBeam(T, [0.060, 1.406, 0.062], [0.0, 1.252, 0.159], 0.018, 0.018, NC.red);
  addBox(T, 0.0, 1.208, 0.166, 0.062, 0.078, 0.026, NC.badge);
  addBox(T, 0.0, 1.242, 0.172, 0.036, 0.022, 0.028, NC.brass);

  // left arm and handgun (it kicks back and up on recoil)
  addLimb(T, [-0.200, 1.345, 0.0], [-0.295, 1.205, 0.022], 0.080, 0.070, 6, NC.top);
  addLimb(T, [-0.295, 1.205, 0.022], [-0.350, 1.105, 0.085], 0.061, 0.054, 6, NC.skin);
  addLimb(T, [-0.350, 1.105, 0.085], gOff(-0.250, 1.045, 0.320), 0.054, 0.046, 6, NC.skin);
  const handG = gOff(-0.235, 1.040, 0.345);
  addEllipsoid(T, handG[0], handG[1], handG[2], 0.055, 0.055, 0.056, 6, 3, NC.skin);
  addBeam(T, gOff(-0.235, 1.078, 0.335), gOff(-0.235, 1.078, 0.565), 0.046, 0.062, NC.gun);
  const slideHi = gOff(-0.235, 1.112, 0.452);
  addBox(T, slideHi[0], slideHi[1], slideHi[2], 0.022, 0.014, 0.17, NC.gunHi);
  addBeam(T, gOff(-0.235, 1.060, 0.345), gOff(-0.235, 0.955, 0.300), 0.040, 0.052, NC.gun);
  const muzzle = gOff(-0.235, 1.082, 0.568);
  addBox(T, muzzle[0], muzzle[1], muzzle[2], 0.028, 0.035, 0.018, NC.gunHi);

  // right arm, hand, and metal bat (rotates around the shoulder for the swing)
  const TR = [];
  addLimb(TR, [0.200, 1.345, 0.0], [0.295, 1.205, 0.020], 0.080, 0.070, 6, NC.top);
  addLimb(TR, [0.295, 1.205, 0.020], [0.350, 1.100, 0.055], 0.061, 0.054, 6, NC.skin);
  addLimb(TR, [0.350, 1.100, 0.055], [0.395, 0.960, 0.165], 0.054, 0.046, 6, NC.skin);
  addEllipsoid(TR, 0.402, 0.935, 0.188, 0.055, 0.058, 0.056, 6, 3, NC.skin);
  const B0 = [0.402, 0.935, 0.188], B1 = [0.800, 0.420, 0.740];
  const H0 = vMix(B0, B1, 0.22);
  addLimb(TR, B0, H0, 0.030, 0.034, 6, NC.grip);
  addLimb(TR, H0, B1, 0.035, 0.060, 6, NC.bat);
  addEllipsoid(TR, B0[0], B0[1], B0[2], 0.042, 0.046, 0.042, 5, 3, NC.grip);
  const batTape = [vMix(B0, B1, 0.355), vMix(B0, B1, 0.395)];
  addLimb(TR, batTape[0], batTape[1], 0.0395, 0.0405, 6, NC.grip);
  rotateAroundY(TR, [0.200, 1.345, 0.0], batAngle);
  for (const t of TR) T.push(t);

  return T;
}

function transformNurse(local, px, pz, yaw, scale) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return mapTris(local, p => {
    const x = p[0] * scale, y = p[1] * scale, z = p[2] * scale;
    return [px + x * c + z * s, y, pz - x * s + z * c];
  });
}
function nurseLocalToWorld(px, pz, yaw, local) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const x = local[0] * NURSE_SCALE, y = local[1] * NURSE_SCALE, z = local[2] * NURSE_SCALE;
  return [px + x * c + z * s, y, pz - x * s + z * c];
}

/* =====================================================================
   5. INFECTED MODEL (LOCAL SPACE, FACING +Z)
   ===================================================================== */
function buildZombieLocal(z, t) {
  const T = [];
  const sway = Math.sin(t * 1.55 + z.seed * 2.1) * 0.03;
  const lean = (z.lean !== undefined ? z.lean : 0.05) + sway * 0.4;
  const k = z.seed;
  const skin = C(z.skin), skinDk = C(z.skinDk), shirt = C(z.shirt), shirtDk = C(z.shirtDk), pants = C(z.pants), boot = C('#1a1c1a'), hair = C(z.hair);
  const eye = C('#d8ff9a');

  // boots, legs
  for (const side of [-1, 1]) {
    const x = side * 0.116;
    const step = side < 0 ? 0.035 : -0.025;
    addBox(T, x, 0.060, 0.035 + step, 0.125, 0.12, 0.28, boot);
    addLimb(T, [x, 0.11, step], [x, 0.48, 0.0], 0.070, 0.084, 6, pants);
    addLimb(T, [x, 0.46, 0.0], [x * 0.95, 0.87, 0.02], 0.084, 0.100, 6, pants);
  }
  addEllipsoid(T, 0, 0.915, 0.01, 0.195, 0.135, 0.135, 8, 4, C(z.pants));

  // hunched torso, grey-green scrub rags
  addLoft(T, [
    { y: 0.915, rx: 0.195, rz: 0.135, z: 0.00 },
    { y: 1.04, rx: 0.178, rz: 0.125, z: 0.015 + lean * 0.3 },
    { y: 1.17, rx: 0.192, rz: 0.137, z: 0.040 + lean * 0.7 },
    { y: 1.30, rx: 0.208, rz: 0.130, z: 0.075 + lean },
    { y: 1.375, rx: 0.120, rz: 0.085, z: 0.105 + lean }
  ], 8, shirt);
  // ragged shoulder hump / torn shirt hem
  addEllipsoid(T, 0.0, 1.335, 0.035 + lean, 0.195, 0.085, 0.122, 7, 3, shirtDk);
  addEllipsoid(T, -0.02, 0.935, 0.135, 0.11, 0.055, 0.035, 6, 3, shirtDk);

  // neck and tilted head
  addLimb(T, [0, 1.36, 0.085 + lean], [0, 1.46, 0.142 + lean], 0.050, 0.047, 6, skin);
  addEllipsoid(T, 0, 1.540, 0.190 + lean, 0.110, 0.136, 0.118, 7, 4, skin);
  addEllipsoid(T, 0, 1.458, 0.232 + lean, 0.076, 0.058, 0.076, 6, 3, skinDk);
  addEllipsoid(T, 0, 1.635, 0.125 + lean, 0.094, 0.046, 0.086, 6, 3, hair);
  // bright infected eyes and a dark mouth
  addBox(T, -0.043, 1.558, 0.293 + lean, 0.032, 0.022, 0.024, eye, { emissive: true });
  addBox(T, 0.043, 1.558, 0.293 + lean, 0.032, 0.022, 0.024, eye, { emissive: true });
  addBox(T, 0, 1.474, 0.293 + lean, 0.078, 0.024, 0.022, C('#2a1c19'));

  // one arm reaches for her, the other hangs heavy
  const reach = z.reach || 1.0;
  addLimb(T, [-0.19, 1.32, 0.07 + lean], [-0.29, 1.19, 0.15 + lean], 0.073, 0.062, 6, shirt);
  addLimb(T, [-0.29, 1.19, 0.15 + lean], [-0.24 - 0.02 * k, 1.06, 0.40 * reach + lean], 0.056, 0.045, 6, skin);
  addEllipsoid(T, -0.235 - 0.02 * k, 1.045, 0.435 * reach + lean, 0.052, 0.057, 0.062, 6, 3, skinDk);
  addLimb(T, [0.19, 1.32, 0.07 + lean], [0.278, 1.16, 0.105 + lean], 0.073, 0.061, 6, shirt);
  addLimb(T, [0.278, 1.16, 0.105 + lean], [0.272, 0.955, 0.22 + lean], 0.054, 0.044, 6, skin);
  addEllipsoid(T, 0.272, 0.925, 0.235 + lean, 0.050, 0.057, 0.058, 6, 3, skinDk);

  // ragged wrapper strips for silhouette break-up
  addBox(T, 0.12, 1.30, 0.10 + lean, 0.075, 0.11, 0.025, shirtDk);
  addBox(T, -0.135, 1.11, 0.125 + lean, 0.07, 0.085, 0.025, shirtDk);

  return T;
}

function buildZombieTris(z, t) {
  const local = buildZombieLocal(z, t);
  const s = z.scale || 1;
  const fallA = (z.fall || 0) * PI * 0.5;
  const cf = Math.cos(fallA), sf = Math.sin(fallA);
  const cy = Math.cos(z.yaw || 0), sy = Math.sin(z.yaw || 0);
  return mapTris(local, p => {
    const x = p[0] * s, y = p[1] * s, zz = p[2] * s;
    // fall backwards, away from the nurse: rotate around local X at the feet
    const y1 = y * cf + zz * sf;
    const z1 = -y * sf + zz * cf;
    return [z.x + x * cy + z1 * sy, y1, z.z - x * sy + z1 * cy];
  });
}

function zombieHeadWorld(z, localZ, localY) {
  const s = z.scale || 1;
  const fallA = (z.fall || 0) * PI * 0.5;
  const cf = Math.cos(fallA), sf = Math.sin(fallA);
  const cy = Math.cos(z.yaw || 0), sy = Math.sin(z.yaw || 0);
  const y = localY * s, zz = localZ * s;
  const y1 = y * cf + zz * sf, z1 = -y * sf + zz * cf;
  return [z.x + z1 * sy, y1, z.z + z1 * cy];
}

const PALETTE = {
  goldCore: [255, 222, 146], gold: [255, 193, 100], greenCore: [168, 255, 196], green: [104, 238, 162],
  whiteHot: [255, 246, 216], blue: [143, 212, 242], flashHot: [255, 241, 196]
};

/* =====================================================================
   6. CAMERA, CAMERA-SPACE PROJECTION, TRIANGLE + GLOW PASSES
   ===================================================================== */
function makeCam(pos, target, fovY, aspect, cols, rows) {
  const fwd = vNorm(vSub(target, pos));
  const right = vNorm(vCross([0, 1, 0], fwd));
  const upv = vNorm(vCross(fwd, right));
  const f = 1 / Math.tan(fovY / 2);
  return {
    pos, target, fwd, right, upv, f, aspect, cols, rows,
    depth(p) { return (p[0] - pos[0]) * fwd[0] + (p[1] - pos[1]) * fwd[1] + (p[2] - pos[2]) * fwd[2]; },
    project(p) {
      const dx = p[0] - pos[0], dy = p[1] - pos[1], dz = p[2] - pos[2];
      const cz = dx * fwd[0] + dy * fwd[1] + dz * fwd[2];
      if (cz <= 0.12) return null;
      const cx = dx * right[0] + dy * right[1] + dz * right[2];
      const cy = dx * upv[0] + dy * upv[1] + dz * upv[2];
      return {
        x: ((cx / cz) * (f / aspect) * 0.5 + 0.5) * cols,
        y: (0.5 - (cy / cz) * f * 0.5) * rows,
        z: cz,
        ppmX: f * cols / (2 * cz * aspect),
        ppmY: f * rows / (2 * cz)
      };
    }
  };
}

const SCENE_LIGHT = vNorm([-0.42, 0.86, -0.38]);
const SCENE_FILL = vNorm([0.56, 0.18, -0.52]);
const SCENE_LIGHT2 = vNorm([0.12, 0.95, 0.2]);

function drawBufferTris(bctx, cam, tris, opts) {
  if (!tris || !tris.length) return;
  opts = opts || {};
  const ambient = opts.ambient !== undefined ? opts.ambient : 0.36;
  const key = opts.key !== undefined ? opts.key : 0.64;
  const fill = opts.fill !== undefined ? opts.fill : 0.12;
  const rim = opts.rim !== undefined ? opts.rim : 0.28;
  const flash = opts.flash || 0, dim = opts.dim !== undefined ? opts.dim : 1;
  let L = SCENE_LIGHT, L2 = SCENE_FILL;
  if (opts.cameraLight) {
    L = vNorm(vAdd(vSub(vScale(cam.upv, 0.92), vScale(cam.right, 0.44)), vScale(cam.fwd, -0.36)));
    L2 = vNorm(vAdd(vScale(cam.right, 0.9), vScale(cam.upv, 0.12)));
  }
  const items = [];
  const camPos = cam.pos;
  for (let i = 0; i < tris.length; i++) {
    const tr = tris[i];
    const pa = cam.project(tr.a), pb = cam.project(tr.b), pc = cam.project(tr.c);
    if (!pa || !pb || !pc) continue;
    let r, g, b;
    if (tr.emissive) {
      r = tr.col[0]; g = tr.col[1]; b = tr.col[2];
    } else {
      let nx = (tr.b[1] - tr.a[1]) * (tr.c[2] - tr.a[2]) - (tr.b[2] - tr.a[2]) * (tr.c[1] - tr.a[1]);
      let ny = (tr.b[2] - tr.a[2]) * (tr.c[0] - tr.a[0]) - (tr.b[0] - tr.a[0]) * (tr.c[2] - tr.a[2]);
      let nz = (tr.b[0] - tr.a[0]) * (tr.c[1] - tr.a[1]) - (tr.b[1] - tr.a[1]) * (tr.c[0] - tr.a[0]);
      const nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      let vx = camPos[0] - tr.a[0], vy = camPos[1] - tr.a[1], vz = camPos[2] - tr.a[2];
      const vl = Math.sqrt(vx * vx + vy * vy + vz * vz) || 1;
      vx /= vl; vy /= vl; vz /= vl;
      if (nx * vx + ny * vy + nz * vz < 0) { nx = -nx; ny = -ny; nz = -nz; }
      const d1 = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
      const d2 = Math.max(0, nx * L2[0] + ny * L2[1] + nz * L2[2]);
      const ndv = Math.max(0, nx * vx + ny * vy + nz * vz);
      const shade = Math.min(1.34, ambient + key * d1 + fill * d2 + rim * Math.pow(1 - ndv, 1.7));
      const dm = dim * (tr.dim !== undefined ? tr.dim : 1);
      r = tr.col[0] * shade * dm; g = tr.col[1] * shade * dm; b = tr.col[2] * shade * dm;
    }
    if (tr.emissive && dim !== 1) { r *= dim; g *= dim; b *= dim; }
    if (flash > 0) {
      r = lerp(r, PALETTE.flashHot[0], flash);
      g = lerp(g, PALETTE.flashHot[1], flash);
      b = lerp(b, PALETTE.flashHot[2], flash);
    }
    items.push({
      pa, pb, pc, z: (pa.z + pb.z + pc.z) / 3,
      style: 'rgb(' + Math.min(255, Math.max(0, r | 0)) + ',' + Math.min(255, Math.max(0, g | 0)) + ',' + Math.min(255, Math.max(0, b | 0)) + ')'
    });
  }
  items.sort((a, b) => b.z - a.z);
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    bctx.fillStyle = it.style;
    bctx.beginPath();
    bctx.moveTo(it.pa.x, it.pa.y);
    bctx.lineTo(it.pb.x, it.pb.y);
    bctx.lineTo(it.pc.x, it.pc.y);
    bctx.closePath();
    bctx.fill();
  }
}

function rgbCss(c) { return 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')'; }

function addGlow(bctx, x, y, rx, ry, rgb, alpha) {
  if (!(rx > 0.2) || !(ry > 0.2) || !(alpha > 0)) return;
  bctx.save();
  bctx.globalCompositeOperation = 'lighter';
  bctx.translate(x, y);
  bctx.scale(1, ry / rx);
  const g = bctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + alpha + ')');
  g.addColorStop(0.26, 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + (alpha * 0.56) + ')');
  g.addColorStop(0.58, 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + (alpha * 0.2) + ')');
  g.addColorStop(1, 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',0)');
  bctx.fillStyle = g;
  bctx.beginPath();
  bctx.arc(0, 0, rx, 0, TAU);
  bctx.fill();
  bctx.restore();
}

function addGlowAt(bctx, cam, world, radiusWorld, rgb, alpha) {
  const c = cam.project(world);
  if (!c) return;
  addGlow(bctx, c.x, c.y, radiusWorld * c.ppmX, radiusWorld * c.ppmY, rgb, alpha);
}

function addGroundGlow(bctx, cam, x, z, radiusX, radiusZ, rgb, alpha) {
  const c = cam.project([x, 0.02, z]);
  if (!c) return;
  const px = cam.project([x + radiusX, 0.02, z]);
  const pz = cam.project([x, 0.02, z + radiusZ]);
  if (!px || !pz) return;
  const rx = Math.abs(px.x - c.x), ry = Math.abs(pz.y - c.y);
  addGlow(bctx, c.x, c.y, rx, ry, rgb, alpha);
}

function fillPoly(bctx, cam, pts, fill) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const q = cam.project(pts[i]);
    if (!q) return false;
    out.push(q);
  }
  bctx.fillStyle = fill;
  bctx.beginPath();
  bctx.moveTo(out[0].x, out[0].y);
  for (let i = 1; i < out.length; i++) bctx.lineTo(out[i].x, out[i].y);
  bctx.closePath();
  bctx.fill();
  return true;
}

function groundQuad(bctx, cam, x0, x1, z0, z1, y, fill) {
  return fillPoly(bctx, cam, [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], fill);
}

function groundEllipse(bctx, cam, x, z, rx, rz, fill, y, seg) {
  seg = seg || 14;
  const pts = [];
  for (let i = 0; i < seg; i++) {
    const a = TAU * i / seg;
    pts.push([x + Math.cos(a) * rx, y, z + Math.sin(a) * rz]);
  }
  return fillPoly(bctx, cam, pts, fill);
}

function strokeWorldLine(bctx, cam, pts, stroke, width, alpha) {
  const out = [];
  for (const p of pts) {
    const q = cam.project(p);
    if (!q) return false;
    out.push(q);
  }
  bctx.save();
  bctx.globalCompositeOperation = 'lighter';
  bctx.globalAlpha = alpha === undefined ? 1 : alpha;
  bctx.strokeStyle = stroke;
  bctx.lineWidth = width || 1;
  bctx.lineCap = 'round';
  bctx.lineJoin = 'round';
  bctx.beginPath();
  bctx.moveTo(out[0].x, out[0].y);
  for (let i = 1; i < out.length; i++) bctx.lineTo(out[i].x, out[i].y);
  bctx.stroke();
  bctx.restore();
  return true;
}

function forceCell(force, cols, rows, x, y, ch, col) {
  if (!force || x < 0 || y < 0 || x >= cols || y >= rows) return;
  force.set(y * cols + x, { ch, col });
}

/* =====================================================================
   7. ASCII CHARACTER PASS + BLOOM
   ===================================================================== */
function finishView(view, bctx, force) {
  const cols = view.cols, rows = view.rows;
  const img = bctx.getImageData(0, 0, cols, rows).data;
  const c2 = view.charCtx, cw = view.cw, rowH = view.rowH, dpr = view.dpr;
  c2.setTransform(dpr, 0, 0, dpr, 0, 0);
  c2.clearRect(0, 0, view.W, view.H);
  c2.font = '700 ' + view.fontPx.toFixed(2) + 'px ' + CANVAS_FONT_FAMILY;
  c2.textBaseline = 'middle';
  c2.textAlign = 'left';
  const table = CHAR_TABLE, n = CHAR_COUNT - 1;
  const hasForce = force && force.size > 0;

  for (let y = 0; y < rows; y++) {
    const cy = (y + 0.53) * rowH;
    let runStart = -1, runKey = -1, runText = '';
    const flush = () => {
      if (runStart >= 0 && runText.length) {
        const nr = (runKey >> 8) & 15, ng = (runKey >> 4) & 15, nb = runKey & 15;
        c2.fillStyle = 'rgb(' + (nr * 17) + ',' + (ng * 17) + ',' + (nb * 17) + ')';
        c2.fillText(runText, runStart * cw, cy);
      }
      runStart = -1; runKey = -1; runText = '';
    };
    for (let x = 0; x < cols; x++) {
      let ch = ' ', nr = 0, ng = 0, nb = 0, key = -1;
      const fi = hasForce ? force.get(y * cols + x) : undefined;
      if (fi) {
        ch = fi.ch;
        nr = Math.min(15, fi.col[0] >> 4); ng = Math.min(15, fi.col[1] >> 4); nb = Math.min(15, fi.col[2] >> 4);
        key = (nr << 8) | (ng << 4) | nb;
      } else {
        const i = (y * cols + x) * 4;
        const r = img[i], g = img[i + 1], b = img[i + 2];
        const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
        const v = Math.min(1, lum * 1.22);
        const idx = Math.round(v * n);
        if (idx > 0) {
          ch = table[idx].ch;
          nr = Math.min(15, (r * 1.6) >> 4); ng = Math.min(15, (g * 1.6) >> 4); nb = Math.min(15, (b * 1.6) >> 4);
          key = (nr << 8) | (ng << 4) | nb;
        }
      }
      if (ch === ' ') { flush(); continue; }
      if (runStart >= 0 && key === runKey) {
        runText += ch;
      } else {
        flush();
        runStart = x; runKey = key; runText = ch;
      }
    }
    flush();
  }

  // low-res, blurred copies of the character grid become the soft bloom
  const g = view.glowCtx, gw = view.glowCanvas.width, gh = view.glowCanvas.height;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, gw, gh);
  g.imageSmoothingEnabled = true;
  g.drawImage(view.charCanvas, 0, 0, gw, gh);

  const o = view.outCtx;
  o.setTransform(1, 0, 0, 1, 0, 0);
  o.globalCompositeOperation = 'source-over';
  o.globalAlpha = 1;
  o.filter = 'none';
  o.imageSmoothingEnabled = true;
  o.clearRect(0, 0, view.outCanvas.width, view.outCanvas.height);
  o.drawImage(view.charCanvas, 0, 0, view.outCanvas.width, view.outCanvas.height);
  o.save();
  o.globalCompositeOperation = 'lighter';
  o.imageSmoothingEnabled = true;
  o.filter = 'blur(' + (2.6 * dpr).toFixed(2) + 'px)';
  o.globalAlpha = 0.52;
  o.drawImage(view.glowCanvas, 0, 0, view.outCanvas.width, view.outCanvas.height);
  o.filter = 'blur(' + (7.5 * dpr).toFixed(2) + 'px)';
  o.globalAlpha = 0.38;
  o.drawImage(view.glowCanvas, 0, 0, view.outCanvas.width, view.outCanvas.height);
  o.restore();
}