// Geometry for every solid thing in the world. One Mesh object collects
// triangles with vertex colours, so a whole street is a single draw call.
// The same shapes are built at different proportions per art style.

import { styleColour, shade } from './art.js';
import { addChicagoHouse } from './chicago.js';
import { drawEditedWindows } from './windows.js';
import { CELL, HALF, SURF } from './world.js';

const colourCache = new Map();
// styleKey is the style name ('greywater', 'cartoon' or 'pixel'), never the
// style object: styleColour needs the name to pick the right colour rule.
function col(hex, styleKey) {
  const key = styleKey + hex;
  let v = colourCache.get(key);
  if (!v) { v = styleColour(hex, styleKey); colourCache.set(key, v); }
  const h = v.replace('#', '');
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
}

export class Mesh {
  constructor(style, styleKey) {
    this.style = style;
    this.styleKey = styleKey || 'greywater';
    this.pos = []; this.nor = []; this.col = []; this.idx = [];
    this.sway = []; this.oSway = [];
    this.oPos = []; this.oIdx = [];
    // leaves bend in the wind: sway grows with the height above swingY
    this.swing = 0; this.swingY = 0;
    this.ox = 0; this.oy = 0; this.oz = 0; this.yaw = 0;
    this.faceShade = !!style.blocky;
    this.outline = !!style.outline;
    this.k = style.outlineSize || 0;
    // paper: every face carries the size of the piece, so the shader can draw a
    // thin light line along each cut edge at a constant width in the world
    this.paper = !!style.paper;
    this.edgeW = style.paperEdgeWidth || 0.05;
    this.paperUV = [];
    this.quadCount = 0;
    // far tree cards: still write vertices (baked light and old saves stay
    // matched to the same vertex count), but skip the index triangles.
    this.skipIdx = false;
    // optional per-tree index capture for Realistic near/far LOD swaps
    this.captureIdx = null;
    // low-poly: neighbouring triangles take slightly different tones, and no
    // piece is thinner than one visible line
    this.faceJitter = style.faceJitter || 0;
    this.minThick = style.minThick || 0;
    // realistic: per-vertex surface class (0 none, 1 brick, 2 greystone,
    // 3 shingles, 4 plain wall), so the photo shader knows what it draws
    this.realistic = !!style.realistic;
    this.realMats = [];
    this.realSurf = 0;
    this.winFrames = 0;
    // baked corner light: one value per vertex, filled by the save-time bake.
    // baked = true skips the pass 3 painted contact bands for this mesh.
    this.light = [];
    this.baked = false;
  }
  origin(x, y, z, yaw) { this.ox = x; this.oy = y; this.oz = z; this.yaw = yaw || 0; return this; }
  _w(p) {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    let x = p[0] * c - p[2] * s + this.ox;
    let y = p[1] + this.oy;
    let z = p[0] * s + p[2] * c + this.oz;
    return [x, y, z];
  }
  // a,b,c,d counter-clockwise seen from outside. Optional hex2 makes a
  // vertical gradient: hex at the lowest corner, hex2 at the highest.
  quad(a, b, c, d, hex, center, hex2) {
    const A = this._w(a), B = this._w(b), C = this._w(c), D = this._w(d);
    const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2];
    const vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    let len = Math.hypot(nx, ny, nz);
    if (len < 1e-6) {
      // a squat quad, e.g. the ring at the pole of a sphere: use the direction
      // from the centre of the shape out to the middle of the quad
      const c0 = center ? this._w(center) : [0, 0, 0];
      nx = (A[0] + B[0] + C[0] + D[0]) / 4 - c0[0];
      ny = (A[1] + B[1] + C[1] + D[1]) / 4 - c0[1];
      nz = (A[2] + B[2] + C[2] + D[2]) / 4 - c0[2];
      len = Math.hypot(nx, ny, nz);
    }
    if (len < 1e-6) { nx = 0; ny = 1; nz = 0; len = 1; }
    nx /= len; ny /= len; nz /= len;
    const rgb = col(hex, this.styleKey);
    const rgb2 = hex2 ? col(hex2, this.styleKey) : null;
    let qMinY = 0, qMaxY = 1;
    if (rgb2) {
      const ys = [a[1], b[1], c[1], d[1]];
      qMinY = Math.min(...ys); qMaxY = Math.max(...ys);
    }
    // pixel look: one flat tone per face, no lighting gradient at all
    let f = 1;
    if (this.faceShade) {
      const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
      if (ny > 0.6) f = 1.0;
      else if (ny < -0.6) f = 0.5;
      else if (ax > az) f = 0.86;
      else f = 0.7;
    }
    if (this.faceJitter) {
      // low-poly: a small fixed offset per triangle, so two triangles in the
      // same plane still read as two folded planes
      const h = Math.sin((this.quadCount + 1) * 12.9898) * 43758.5453;
      f *= 1 + ((h - Math.floor(h)) - 0.5) * 2 * this.faceJitter;
    }
    // Realistic bungalow facade: the front face carries surface 5, with V in
    // the fraction of aReal (5.0..5.9) and U in sway (walls never sway). No
    // extra buffer attribute, so the phone keeps its small vertex layout.
    const isFacade = this.realistic && this.realSurf === 5;
    let fMinX = 0, fMaxX = 1, fMinY = 0, fMaxY = 1;
    if (isFacade) {
      const xs = [a[0], b[0], c[0], d[0]], ys = [a[1], b[1], c[1], d[1]];
      fMinX = Math.min(...xs); fMaxX = Math.max(...xs);
      fMinY = Math.min(...ys); fMaxY = Math.max(...ys);
    }
    const base = this.pos.length / 3;
    const sw = this.swing, swY = this.swingY;
    for (let vi = 0; vi < 4; vi++) {
      const P = [A, B, C, D][vi];
      const L = [a, b, c, d][vi];
      this.pos.push(P[0], P[1], P[2]);
      this.nor.push(nx, ny, nz);
      if (rgb2) {
        const t = qMaxY > qMinY ? (L[1] - qMinY) / (qMaxY - qMinY) : 0;
        this.col.push((rgb[0] * (1 - t) + rgb2[0] * t) * f, (rgb[1] * (1 - t) + rgb2[1] * t) * f, (rgb[2] * (1 - t) + rgb2[2] * t) * f);
      } else {
        this.col.push(rgb[0] * f, rgb[1] * f, rgb[2] * f);
      }
      if (isFacade) {
        const fu = fMaxX > fMinX ? (L[0] - fMinX) / (fMaxX - fMinX) : 0;
        const fv = fMaxY > fMinY ? (L[1] - fMinY) / (fMaxY - fMinY) : 0;
        this.sway.push(fu);
        this.realMats.push(5 + fv * 0.9);
      } else {
        this.sway.push(sw ? Math.max(0, P[1] - swY) * sw : 0);
        if (this.realistic) this.realMats.push(this.realSurf);
      }
      if (this.realistic) this.light.push(0);
    }
    if (this.paper) {
      // per vertex: distance along the piece, and the size of the piece
      const wdt = Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]);
      const hgt = Math.hypot(D[0] - A[0], D[1] - A[1], D[2] - A[2]);
      this.paperUV.push(0, 0, wdt, hgt, wdt, 0, wdt, hgt, wdt, hgt, wdt, hgt, 0, hgt, wdt, hgt);
    }
    if (this.captureIdx) this.captureIdx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    if (!this.skipIdx) this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    if (this.outline) {
      const ctr = center
        ? this._w(center)
        : [(A[0] + B[0] + C[0] + D[0]) / 4, (A[1] + B[1] + C[1] + D[1]) / 4, (A[2] + B[2] + C[2] + D[2]) / 4];
      const ob = this.oPos.length / 3;
      for (const P of [A, B, C, D]) {
        let dx = P[0] - ctr[0], dy = P[1] - ctr[1], dz = P[2] - ctr[2];
        const l = Math.hypot(dx, dy, dz) || 1;
        this.oPos.push(P[0] + (dx / l) * this.k, P[1] + (dy / l) * this.k, P[2] + (dz / l) * this.k);
        this.oSway.push(sw ? Math.max(0, P[1] - swY) * sw : 0);
      }
      this.oIdx.push(ob, ob + 1, ob + 2, ob, ob + 2, ob + 3);
    }
    this.quadCount++;
  }
  tri(a, b, c, hex, center) { this.quad(a, b, c, c, hex, center); }
  // a quad with the winding corrected, so a cut-out polygon faces outward
  quadN(a, b, c, d, hex, nx, ny, nz) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * nx + cy * ny + cz * nz < 0) return this.quad(a, d, c, b, hex);
    return this.quad(a, b, c, d, hex);
  }
  // a triangle with the winding corrected
  triN(a, b, c, hex, nx, ny, nz) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * nx + cy * ny + cz * nz < 0) return this.quad(a, c, b, b, hex);
    return this.quad(a, b, c, c, hex);
  }
  // Low-poly: a shard of big flat triangles. A ring of points with one point
  // above and one below, so a crown or a rock is a few large planes.
  shard(cx, cy, cz, r, h, hex, sides = 5, squash = 1, rot = 0) {
    const n = Math.max(3, sides);
    const ring = [];
    for (let i = 0; i < n; i++) {
      const a = rot + (i / n) * Math.PI * 2;
      ring.push([cx + Math.cos(a) * r, cy, cz + Math.sin(a) * r * squash]);
    }
    const top = [cx, cy + h, cz];
    const bot = [cx, cy - h * 0.55, cz];
    for (let i = 0; i < n; i++) {
      const a = ring[i], b = ring[(i + 1) % n];
      this.triN(top, a, b, hex, 0, 1, 0);
      this.triN(bot, b, a, hex, 0, -1, 0);
    }
    return this;
  }
  // Paper: the inside of a card cap has no cut edge, so no light line there
  noEdge() {
    if (!this.paper) return;
    const n = this.paperUV.length;
    for (let i = n - 16; i < n; i += 4) {
      this.paperUV[i] = 500; this.paperUV[i + 1] = 500;
      this.paperUV[i + 2] = 1000; this.paperUV[i + 3] = 1000;
    }
  }
  // Paper: a flat cut card of any outline. pts are [x, z] pairs in local space,
  // th is the card thickness, so every piece has a real side and a cut edge.
  prism(pts, y, th, hex) {
    const h = th / 2;
    let area = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      area += a[0] * b[1] - b[0] * a[1];
    }
    const q = area < 0 ? pts.slice().reverse() : pts;
    const n = q.length;
    for (let i = 0; i < n; i++) {
      const a = q[i], b = q[(i + 1) % n];
      this.triN([0, y + h, 0], [a[0], y + h, a[1]], [b[0], y + h, b[1]], hex, 0, 1, 0);
      this.noEdge();
      this.triN([0, y - h, 0], [b[0], y - h, b[1]], [a[0], y - h, a[1]], hex, 0, -1, 0);
      this.noEdge();
      const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      const l = Math.hypot(mx, mz) || 1;
      this.quadN([a[0], y - h, a[1]], [b[0], y - h, b[1]], [b[0], y + h, b[1]], [a[0], y + h, a[1]], hex, mx / l, 0, mz / l);
    }
    return this;
  }
  // ---- clay: smooth-shaded rounded pieces ---------------------------------
  _wn(n) {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    return [n[0] * c - n[2] * s, n[1], n[0] * s + n[2] * c];
  }
  // a quad with one normal per corner, so a beveled edge shades as a round edge
  cquad(P, hex, N) {
    let pts = P.map((p) => this._w(p));
    let nrm = N ? N.map((n) => this._wn(n)) : null;
    // Newell normal: still correct when the first edge is zero, as at the pole
    // of a blob where two corners are the same point
    let gx = 0, gy = 0, gz = 0;
    for (let i = 0; i < 4; i++) {
      const a = pts[i], b = pts[(i + 1) % 4];
      gx += (a[1] - b[1]) * (a[2] + b[2]);
      gy += (a[2] - b[2]) * (a[0] + b[0]);
      gz += (a[0] - b[0]) * (a[1] + b[1]);
    }
    const gl = Math.hypot(gx, gy, gz);
    if (gl < 1e-8) return;
    gx /= gl; gy /= gl; gz /= gl;
    if (nrm) {
      const mx = (nrm[0][0] + nrm[1][0] + nrm[2][0] + nrm[3][0]) / 4;
      const my = (nrm[0][1] + nrm[1][1] + nrm[2][1] + nrm[3][1]) / 4;
      const mz = (nrm[0][2] + nrm[1][2] + nrm[2][2] + nrm[3][2]) / 4;
      if (gx * mx + gy * my + gz * mz < 0) {
        pts = [pts[0], pts[3], pts[2], pts[1]];
        nrm = [nrm[0], nrm[3], nrm[2], nrm[1]];
      }
    }
    const rgb = col(hex, this.styleKey);
    const base = this.pos.length / 3;
    const sw = this.swing, swY = this.swingY;
    for (let i = 0; i < 4; i++) {
      const p = pts[i];
      this.pos.push(p[0], p[1], p[2]);
      const n = nrm ? nrm[i] : [gx, gy, gz];
      this.nor.push(n[0], n[1], n[2]);
      this.col.push(rgb[0], rgb[1], rgb[2]);
      this.sway.push(sw ? Math.max(0, p[1] - swY) * sw : 0);
      if (this.realistic) { this.realMats.push(this.realSurf); this.light.push(0); }
    }
    if (this.captureIdx) this.captureIdx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    if (!this.skipIdx) this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    this.quadCount++;
  }
  ctri(A, B, C, hex, n) {
    this.cquad([A, B, C, C], hex, n ? [n, n, n, n] : null);
  }
  // Clay: a box with every edge bevelled and every corner cut, shaded smooth.
  // 6 face quads, 12 edge strips and 8 corner triangles = 26 faces per box.
  rbox(cx, cy, cz, sx, sy, sz, hex, bevel) {
    if (this.minThick) {
      sx = Math.max(this.minThick, sx); sy = Math.max(this.minThick, sy); sz = Math.max(this.minThick, sz);
    }
    const h = [sx / 2, sy / 2, sz / 2];
    const b = Math.min(bevel || this.style.clayBevel || 0.14, h[0] * 0.9, h[1] * 0.9, h[2] * 0.9);
    // P(S, a): the point at sign vector S, at full size on axis a and inset by
    // the bevel on the other two axes
    const P = (S, a) => [
      cx + S[0] * (h[0] - (a === 0 ? 0 : b)),
      cy + S[1] * (h[1] - (a === 1 ? 0 : b)),
      cz + S[2] * (h[2] - (a === 2 ? 0 : b)),
    ];
    const ax = (a, s) => [a === 0 ? s : 0, a === 1 ? s : 0, a === 2 ? s : 0];
    // 6 faces
    for (let a = 0; a < 3; a++) {
      const u = (a + 1) % 3, v = (a + 2) % 3;
      for (const s of [-1, 1]) {
        const n = ax(a, s);
        const S = (su, sv) => { const t = [0, 0, 0]; t[a] = s; t[u] = su; t[v] = sv; return t; };
        this.cquad([P(S(-1, -1), a), P(S(1, -1), a), P(S(1, 1), a), P(S(-1, 1), a)], hex, [n, n, n, n]);
      }
    }
    // 12 edge strips, each blending from one face normal to the next
    for (let a = 0; a < 3; a++) {
      for (let a2 = a + 1; a2 < 3; a2++) {
        const w = 3 - a - a2;
        for (const sa of [-1, 1]) for (const s2 of [-1, 1]) {
          const n1 = ax(a, sa), n2 = ax(a2, s2);
          const S = (sw) => { const t = [0, 0, 0]; t[a] = sa; t[a2] = s2; t[w] = sw; return t; };
          this.cquad([P(S(-1), a), P(S(1), a), P(S(1), a2), P(S(-1), a2)], hex, [n1, n1, n2, n2]);
        }
      }
    }
    // 8 corner triangles
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      const S = [sx, sy, sz];
      this.cquad([P(S, 0), P(S, 1), P(S, 2), P(S, 2)], hex, [ax(0, sx), ax(1, sy), ax(2, sz), ax(2, sz)]);
    }
    return this;
  }
  // Clay: a soft rounded blob with an optional thumb dent along one direction
  csphere(cx, cy, cz, r, hex, seg = 8, rings = 5, sy = 1, dent = 0, dir = [0.4, 0.85, 0.3]) {
    const dl = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    const dx0 = dir[0] / dl, dy0 = dir[1] / dl, dz0 = dir[2] / dl;
    const P = (t, a) => {
      const dx = Math.sin(t) * Math.cos(a), dy = Math.cos(t), dz = Math.sin(t) * Math.sin(a);
      let rr = r;
      if (dent) { const k = Math.max(0, dx * dx0 + dy * dy0 + dz * dz0); rr *= 1 - dent * k * k; }
      return [cx + dx * rr, cy + dy * rr * sy, cz + dz * rr * sy];
    };
    const N = (t, a) => [Math.sin(t) * Math.cos(a), Math.cos(t) / sy, Math.sin(t) * Math.sin(a)];
    for (let j = 0; j < rings; j++) {
      const t0 = (j / rings) * Math.PI, t1 = ((j + 1) / rings) * Math.PI;
      for (let i = 0; i < seg; i++) {
        const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
        this.cquad([P(t0, a0), P(t0, a1), P(t1, a1), P(t1, a0)], hex, [N(t0, a0), N(t0, a1), N(t1, a1), N(t1, a0)]);
      }
    }
    return this;
  }
  // Clay: a pressed-in panel on a wall, facing +z (dir 1) or -z (dir -1).
  // A dark socket ring first, then a slightly pillowed panel inside it.
  cpanel(x, y, z, w, h, hex, dir = 1, frameHex) {
    const nz = dir;
    const z1 = z + nz * 0.12, z2 = z + nz * 0.18, rim = 0.12;
    const dark = frameHex || shade(hex, -0.42);
    const outer = [[-w / 2 - rim, -h / 2 - rim], [w / 2 + rim, -h / 2 - rim], [w / 2 + rim, h / 2 + rim], [-w / 2 - rim, h / 2 + rim]];
    const inner = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
    const n = [0, 0, nz];
    for (let i = 0; i < 4; i++) {
      const a = outer[i], c = outer[(i + 1) % 4], b = inner[(i + 1) % 4], d = inner[i];
      this.cquad([[x + a[0], y + a[1], z1], [x + c[0], y + c[1], z1], [x + b[0], y + b[1], z1], [x + d[0], y + d[1], z1]], dark, [n, n, n, n]);
    }
    // the panel itself: a soft pillow, its corner normals leaning outward
    const P = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([px, py]) => [x + px, y + py, z2]);
    const N = [[-0.5, -0.5, nz], [0.5, -0.5, nz], [0.5, 0.5, nz], [-0.5, 0.5, nz]];
    this.cquad(P, hex, N);
    return this;
  }

  box(cx, cy, cz, sx, sy, sz, hex, yaw, frontSurf) {
    if (this.minThick) {
      // low-poly: a piece thinner than the minimum is grown to it, so nothing
      // folds flat and every side face still shows
      sx = Math.max(this.minThick, sx);
      sy = Math.max(this.minThick, sy);
      sz = Math.max(this.minThick, sz);
    }
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const ca = Math.cos(yaw || 0), sa = Math.sin(yaw || 0);
    const P = (x, y, z) => [cx + x * ca + z * sa, cy + y, cz - x * sa + z * ca];
    const p000 = P(-hx, -hy, -hz), p100 = P(hx, -hy, -hz), p110 = P(hx, hy, -hz), p010 = P(-hx, hy, -hz);
    const p001 = P(-hx, -hy, hz), p101 = P(hx, -hy, hz), p111 = P(hx, hy, hz), p011 = P(-hx, hy, hz);
    const ctr = [cx, cy, cz];
    const prevSurf = this.realSurf;
    if (frontSurf !== undefined) this.realSurf = frontSurf;
    this.quad(p001, p101, p111, p011, hex, ctr); // front +z
    this.realSurf = prevSurf;
    this.quad(p100, p000, p010, p110, hex, ctr); // back
    this.quad(p101, p100, p110, p111, hex, ctr); // right
    this.quad(p000, p001, p011, p010, hex, ctr); // left
    this.quad(p010, p011, p111, p110, hex, ctr); // top
    this.quad(p000, p100, p101, p001, hex, ctr); // bottom
    return this;
  }
  cylinder(cx, cy, cz, r, h, seg, hex, rTop) {
    const rt = rTop === undefined ? r : rTop;
    const ctr = [cx, cy + h / 2, cz];
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const x0 = cx + Math.cos(a0) * r, z0 = cz + Math.sin(a0) * r;
      const x1 = cx + Math.cos(a1) * r, z1 = cz + Math.sin(a1) * r;
      const x0t = cx + Math.cos(a0) * rt, z0t = cz + Math.sin(a0) * rt;
      const x1t = cx + Math.cos(a1) * rt, z1t = cz + Math.sin(a1) * rt;
      this.quad([x0, cy, z0], [x1, cy, z1], [x1t, cy + h, z1t], [x0t, cy + h, z0t], hex, ctr);
    }
    return this;
  }
  cone(cx, cy, cz, r, h, seg, hex) {
    const ctr = [cx, cy + h / 2, cz];
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      this.quad([cx + Math.cos(a0) * r, cy, cz + Math.sin(a0) * r],
        [cx + Math.cos(a1) * r, cy, cz + Math.sin(a1) * r],
        [cx, cy + h, cz], [cx, cy + h, cz], hex, ctr);
    }
    return this;
  }
  sphere(cx, cy, cz, r, hex, seg = 7, rings = 4, sy = 1) {
    const ctr = [cx, cy, cz];
    for (let j = 0; j < rings; j++) {
      const t0 = (j / rings) * Math.PI, t1 = ((j + 1) / rings) * Math.PI;
      for (let i = 0; i < seg; i++) {
        const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
        const P = (t, a) => [cx + Math.sin(t) * Math.cos(a) * r, cy + Math.cos(t) * r * sy, cz + Math.sin(t) * Math.sin(a) * r];
        this.quad(P(t0, a0), P(t0, a1), P(t1, a1), P(t1, a0), hex, ctr);
      }
    }
    return this;
  }
  // Realistic tree crown lump: a rounded ellipsoid with smooth normals and
  // uneven edges. seg 6 x 2 bands = 36 triangles, so a whole crown stays low.
  lump(cx, cy, cz, rx, ry, rz, hex, seg = 6, bands = 3, seed = 0, jitter = 0.09, yaw = 0) {
    const n = Math.max(4, seg), nb = Math.max(2, bands);
    const cyaw = Math.cos(yaw || 0), syaw = Math.sin(yaw || 0);
    const hash = (k) => {
      const v = Math.sin((seed + 1) * 12.9898 + k * 78.233) * 43758.5453;
      return v - Math.floor(v);
    };
    const rings = [];
    for (let i = 1; i <= nb; i++) {
      const theta = (i / (nb + 1)) * Math.PI;
      const y = Math.cos(theta), rr = Math.sin(theta);
      const row = [];
      for (let j = 0; j < n; j++) {
        const a = (j / n) * Math.PI * 2;
        const pert = 1 + (hash(i * 13 + j * 7) - 0.5) * jitter;
        const lx = Math.cos(a) * rr * rx * pert;
        const ly = y * ry * pert;
        const lz = Math.sin(a) * rr * rz * pert;
        let nx = lx / (rx * rx), ny = ly / (ry * ry), nz = lz / (rz * rz);
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl; ny /= nl; nz /= nl;
        row.push({
          p: [cx + lx * cyaw - lz * syaw, cy + ly, cz + lx * syaw + lz * cyaw],
          n: [nx * cyaw - nz * syaw, ny, nx * syaw + nz * cyaw],
        });
      }
      rings.push(row);
    }
    const top = { p: [cx, cy + ry, cz], n: [0, 1, 0] };
    const bot = { p: [cx, cy - ry, cz], n: [0, -1, 0] };
    for (let j = 0; j < n; j++) {
      const j1 = (j + 1) % n;
      const a = rings[0][j], b = rings[0][j1];
      this.cquad([top.p, a.p, b.p, top.p], hex, [top.n, a.n, b.n, top.n]);
      for (let i = 0; i < nb - 1; i++) {
        const c = rings[i][j], d = rings[i][j1], e = rings[i + 1][j1], f = rings[i + 1][j];
        this.cquad([c.p, d.p, e.p, f.p], hex, [c.n, d.n, e.n, f.n]);
      }
      const g = rings[nb - 1][j], h = rings[nb - 1][j1];
      this.cquad([g.p, bot.p, bot.p, h.p], hex, [g.n, bot.n, bot.n, h.n]);
    }
    return this;
  }
  // Realistic tree branch: a tapered tube between two points with smooth
  // radial normals. Its ends sit inside the trunk and the crown lump.
  branch(ax, ay, az, bx, by, bz, r0, r1, hex, seg = 5) {
    const n = Math.max(3, seg);
    let dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz) || 1;
    dx /= len; dy /= len; dz /= len;
    let ux, uy, uz;
    if (Math.abs(dy) < 0.9) { ux = -dz; uy = 0; uz = dx; } else { ux = 1; uy = 0; uz = 0; }
    const ul = Math.hypot(ux, uy, uz) || 1;
    ux /= ul; uy /= ul; uz /= ul;
    const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
    const ring = (cx, cy, cz, r) => {
      const out = [];
      for (let j = 0; j < n; j++) {
        const a = (j / n) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        const nx = ux * ca + vx * sa, ny = uy * ca + vy * sa, nz = uz * ca + vz * sa;
        out.push({ p: [cx + nx * r, cy + ny * r, cz + nz * r], n: [nx, ny, nz] });
      }
      return out;
    };
    const A = ring(ax, ay, az, r0), B = ring(bx, by, bz, r1);
    for (let j = 0; j < n; j++) {
      const j1 = (j + 1) % n;
      this.cquad([A[j].p, A[j1].p, B[j1].p, B[j].p], hex,
        [A[j].n, A[j1].n, B[j1].n, B[j].n]);
    }
    return this;
  }
}

// ---- buildings -----------------------------------------------------------

function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

export function buildingSize(era, style, floors) {
  // Pixel style: chunky buildings on a 0.5 grid. Only the main size snaps; the
  // parts hung on it (cornice, floor bands, windows, sign boards) keep their
  // own small offset, so they stay real boxes proud of the wall and no face
  // lands on another face.
  const q = style.blocky ? (v) => Math.max(style.blocky, Math.round(v / style.blocky) * style.blocky) : (v) => v;
  const w = q(4.0 * era.w * style.width);
  const d = q(3.2 * era.d * style.width);
  const fh = q(era.floorH * style.floorH);
  return { w, d, fh, h: fh * floors, floors };
}

function windowRow(m, era, style, floors, w, d, fh, H, r) {
  const glass = era.window;
  const trim = era.trim;
  const cols = Math.max(1, Math.min(3, Math.round(w / 1.25)));
  const gap = w / (cols + 1);
  for (let f = 1; f < floors; f++) {
    const y = f * fh + fh * 0.42;
    const winH = Math.min(fh * 0.52, 0.95) * (style.flat ? 1.12 : 1);
    for (let c = 0; c < cols; c++) {
      const x = -w / 2 + gap * (c + 1);
      const type = era.windowType;
      const zf = d / 2, zb = -d / 2;
      if (type === 'band') {
        m.box(x, y, zf + 0.01, gap * 0.92, winH, 0.06, glass);
        m.box(x, y, zb - 0.01, gap * 0.92, winH, 0.06, glass);
      } else if (type === 'narrow') {
        m.box(x, y, zf + 0.02, gap * 0.34, winH * 1.15, 0.08, glass);
        m.box(x, y, zb - 0.02, gap * 0.34, winH * 1.15, 0.08, glass);
      } else if (type === 'shoji') {
        m.box(x, y, zf + 0.02, gap * 0.92, winH, 0.06, glass);
        m.box(x, y, zf + 0.05, gap * 0.92, 0.05, 0.04, trim);
        m.box(x, y, zf + 0.05, 0.05, winH, 0.04, trim);
      } else if (type === 'lattice') {
        m.box(x, y, zf + 0.02, gap * 0.88, winH, 0.07, glass);
        m.box(x, y + winH * 0.18, zf + 0.06, gap * 0.94, 0.05, 0.05, trim);
        m.box(x, y - winH * 0.18, zf + 0.06, gap * 0.94, 0.05, 0.05, trim);
        m.box(x, y, zf + 0.06, 0.05, winH, 0.05, trim);
      } else if (type === 'arch') {
        m.box(x, y, zf + 0.02, gap * 0.62, winH, 0.07, glass);
        m.box(x, y + winH * 0.62, zf + 0.03, gap * 0.42, 0.14, 0.08, trim);
        m.box(x, y, zb - 0.02, gap * 0.5, winH, 0.07, glass);
      } else if (type === 'shutter') {
        m.box(x, y, zf + 0.02, gap * 0.6, winH, 0.07, glass);
        m.box(x - gap * 0.36, y, zf + 0.03, gap * 0.16, winH, 0.05, era.wall2);
        m.box(x + gap * 0.36, y, zf + 0.03, gap * 0.16, winH, 0.05, era.wall2);
      } else if (type === 'stack') {
        m.box(x, y + winH * 0.28, zf + 0.02, gap * 0.78, winH * 0.52, 0.07, glass);
        m.box(x, y - winH * 0.32, zf + 0.02, gap * 0.78, winH * 0.5, 0.07, glass);
        m.box(x, y, zf + 0.03, gap * 0.86, 0.05, 0.06, trim);
      } else if (type === 'neon') {
        m.box(x, y, zf + 0.02, gap * 0.8, winH, 0.07, glass);
        m.box(x, y + winH * 0.55, zf + 0.05, gap * 0.86, 0.045, 0.05, trim);
      }
    }
  }
  // sides for deeper buildings
  if (d > 2.2) {
    const rows = Math.max(1, Math.floor(floors / 2));
    for (let f = 0; f < rows; f++) {
      const y = (f + 0.75) * fh + fh * 0.35;
      if (y > H - fh * 0.4) continue;
      m.box(w / 2 + 0.02, y, 0, 0.07, fh * 0.45, d * 0.5, glass);
      m.box(-w / 2 - 0.02, y, 0, 0.07, fh * 0.45, d * 0.5, glass);
    }
  }
  return r;
}

function groundFloor(m, era, style, w, d, fh) {
  const doorW = Math.min(0.95, w * 0.3), doorH = Math.min(fh * 0.86, 1.45);
  const zf = d / 2;
  m.box(0, doorH / 2 + 0.04, zf + 0.02, doorW, doorH, 0.08, era.door);
  m.box(0, 0.06, zf + 0.16, doorW + 0.3, 0.12, 0.34, era.trim); // step
  if (era.id === 'oldchina' || era.id === 'modernchina') {
    m.box(0, doorH + 0.12, zf + 0.1, doorW + 0.36, 0.12, 0.2, era.trim);
    // door frame posts
    m.box(-doorW / 2 - 0.06, doorH / 2, zf + 0.05, 0.12, doorH, 0.12, era.trim);
    m.box(doorW / 2 + 0.06, doorH / 2, zf + 0.05, 0.12, doorH, 0.12, era.trim);
  }
  if (era.shop) {
    const sw = w * 0.46;
    m.box(sw * 0.98, fh * 0.55, zf + 0.03, sw, fh * 0.5, 0.08, era.window);
    if (era.id === 'cyber') {
      m.box(sw * 0.98, fh * 0.83, zf + 0.1, sw * 1.04, 0.07, 0.06, era.trim);
      m.box(sw * 0.98, fh * 0.27, zf + 0.1, sw * 1.04, 0.07, 0.06, era.trim);
    } else {
      // awning
      m.box(sw * 0.98, fh * 0.86, zf + 0.22, sw * 1.06, 0.1, 0.44, era.wall2);
      m.box(sw * 0.98, fh * 0.7, zf + 0.42, sw * 1.0, 0.28, 0.06, shade(era.wall2, -0.12));
    }
  }
}

function parapetTop(m, w, d, y, colour) {
  m.box(0, y + 0.18, d / 2 - 0.03, w, 0.36, 0.1, colour);
  m.box(0, y + 0.18, -d / 2 + 0.03, w, 0.36, 0.1, colour);
  m.box(w / 2 - 0.03, y + 0.18, 0, 0.1, 0.36, d, colour);
  m.box(-w / 2 + 0.03, y + 0.18, 0, 0.1, 0.36, d, colour);
  m.box(0, y + 0.02, 0, w, 0.08, d, colour);
}

// Curved, tiled hip roof: concave slope, flared eave, lifted corners.
function curvedRoof(m, w, d, y, rise, colA, colB, opts = {}) {
  const over = opts.over ?? 0.42, ridge = opts.ridge ?? 0.28, lift = opts.lift ?? 0.1, rows = 4;
  const halfW = w / 2 + over, halfD = d / 2 + over;
  const ridgeHalf = Math.max(0.02, halfW * ridge);
  const yAt = (t) => y + rise * Math.pow(t, 1.75) + (t < 0.001 ? 0 : 0);
  const at = (t) => ({
    hw: halfW + (ridgeHalf - halfW) * t,
    hd: halfD * (1 - t) + 0.01,
    y: yAt(t),
  });
  const ring = (t) => {
    const r = at(t);
    return {
      a: [-r.hw, r.y, r.hd], b: [r.hw, r.y, r.hd], c: [r.hw, r.y, -r.hd], e: [-r.hw, r.y, -r.hd],
    };
  };
  const ctr = [0, y + rise * 0.4, 0];
  for (let i = 0; i < rows; i++) {
    const t0 = i / rows, t1 = (i + 1) / rows;
    const A = ring(t0), B = ring(t1);
    const colour = i % 2 === 0 ? colA : colB;
    m.quad(A.a, A.b, B.b, B.a, colour, ctr); // front
    m.quad(A.b, A.c, B.c, B.b, colour, ctr); // right (hip)
    m.quad(A.c, A.e, B.e, B.c, colour, ctr); // back
    m.quad(A.e, A.a, B.a, B.e, colour, ctr); // left
  }
  // flared eave lip
  const lip = y - 0.06;
  const e = 0.16;
  m.quad([-halfW - e, lip, halfD + e * 0.4], [halfW + e, lip, halfD + e * 0.4], [halfW, lip + 0.06, halfD], [-halfW, lip + 0.06, halfD], colB, ctr);
  m.quad([halfW + e, lip, -halfD - e * 0.4], [-halfW - e, lip, -halfD - e * 0.4], [-halfW, lip + 0.06, -halfD], [halfW, lip + 0.06, -halfD], colB, ctr);
  m.quad([halfW + e, lip, halfD + e * 0.4], [halfW + e, lip, -halfD - e * 0.4], [halfW, lip + 0.06, -halfD], [halfW, lip + 0.06, halfD], colB, ctr);
  m.quad([-halfW - e, lip, -halfD - e * 0.4], [-halfW - e, lip, halfD + e * 0.4], [-halfW, lip + 0.06, halfD], [-halfW, lip + 0.06, -halfD], colB, ctr);
  // eave beams under the lip
  const beamY = y - 0.18;
  m.box(0, beamY, halfD, halfW * 2, 0.16, 0.12, colB);
  m.box(0, beamY, -halfD, halfW * 2, 0.16, 0.12, colB);
  m.box(halfW, beamY, 0, 0.12, 0.16, halfD * 2, colB);
  m.box(-halfW, beamY, 0, 0.12, 0.16, halfD * 2, colB);
  // upturned corner tips
  const tipY = y - 0.02 + lift;
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    m.box(sx * halfW * 0.96, tipY, sz * halfD * 0.96, 0.34, 0.1, 0.34, colB, sx * sz * 0.5);
    m.box(sx * (halfW + e * 0.5), tipY + 0.1, sz * (halfD + e * 0.2), 0.2, 0.16, 0.2, colA, sx * sz * 0.7);
  }
  // ridge with end caps
  const topY = y + rise;
  m.box(0, topY + 0.03, 0, ridgeHalf * 2 + 0.3, 0.14, 0.2, colB);
  for (const sx of [-1, 1]) {
    m.box(sx * (ridgeHalf + 0.12), topY + 0.14, 0, 0.18, 0.24, 0.24, colA, sx * 0.35);
  }
}

function roof(m, era, style, w, d, y, seed) {
  const r = rng(seed);
  const ov = style.flat ? 0.34 : 0.26;
  switch (era.roofType) {
    case 'steepGable': {
      const rise = 1.5;
      const hw = w / 2 + ov, hd = d / 2 + ov;
      m.quad([-hw, y, hd], [hw, y, hd], [hw, y + rise, 0], [-hw, y + rise, 0], era.roof, [0, y, 0]);
      m.quad([hw, y, -hd], [-hw, y, -hd], [-hw, y + rise, 0], [hw, y + rise, 0], era.roof, [0, y, 0]);
      // gable ends
      m.tri([-w / 2, y, d / 2], [w / 2, y, d / 2], [0, y + 0.92, 0], era.wall2);
      m.tri([w / 2, y, d / 2], [-w / 2, y, d / 2], [0, y + 0.92, 0], era.wall2);
      m.tri([w / 2, y, -d / 2], [-w / 2, y, -d / 2], [0, y + 0.92, 0], era.wall2);
      m.tri([-w / 2, y, -d / 2], [w / 2, y, -d / 2], [0, y + 0.92, 0], era.wall2);
      m.box(0, y + rise, 0, hw * 2, 0.12, 0.18, era.roof2);
      // half-timber trim
      for (let i = 0; i < 3; i++) {
        const x = -w / 2 + (i + 0.5) * (w / 3);
        m.box(x, y - 0.5, d / 2 + 0.03, 0.1, 1.0, 0.06, era.trim);
      }
      m.box(0, y - 0.05, d / 2 + 0.05, w, 0.12, 0.12, era.trim);
      break;
    }
    case 'flat': {
      m.box(0, y + 0.06, 0, w + ov, 0.12, d + ov, shade(era.roof, 0.05));
      parapetTop(m, w + ov * 0.9, d + ov * 0.9, y, era.wall);
      m.box(0, y + 0.5, d * 0.12, 1.0, 0.9, 0.7, era.wall2); // roof plant
      m.box(0.9, y + 0.35, -d * 0.2, 0.5, 0.6, 0.5, era.trim);
      break;
    }
    case 'curvedHip': {
      curvedRoof(m, w, d, y, 1.15 + r() * 0.1, era.roof, era.roof2, { over: 0.5, ridge: 0.26, lift: 0.14 });
      // red columns at the front
      for (const sx of [-1, 1]) {
        m.box(sx * (w / 2 - 0.16), (y - 0.2) / 2 + 0.1, d / 2 + 0.02, 0.16, y - 0.2, 0.16, era.wall2);
      }
      break;
    }
    case 'curvedHipLow': {
      curvedRoof(m, w, d, y, 0.62, era.roof, era.roof2, { over: 0.44, ridge: 0.62, lift: 0.08 });
      // balcony rail on the top floor
      m.box(0, y - 0.55, d / 2 + 0.2, w * 0.86, 0.06, 0.34, era.trim);
      m.box(0, y - 0.28, d / 2 + 0.34, w * 0.86, 0.12, 0.06, era.trim);
      break;
    }
    case 'pediment': {
      const rise = 0.72, hw = w / 2 + ov, hd = d / 2 + ov;
      m.quad([-hw, y, hd], [hw, y, hd], [hw, y + rise, 0], [-hw, y + rise, 0], era.roof, [0, y, 0]);
      m.quad([hw, y, -hd], [-hw, y, -hd], [-hw, y + rise, 0], [hw, y + rise, 0], era.roof, [0, y, 0]);
      // The gable triangles lie in the same plane as the front roof slope. Pixel
      // draws them on top of it 1:1, which is a fighting face, so it skips them
      // and lets the roof colour show; the slope already covers that area.
      if (!style.blocky) {
        m.tri([-hw, y, hd], [hw, y, hd], [0, y + rise, 0], era.trim);
        m.tri([hw, y, hd], [-hw, y, hd], [0, y + rise, 0], era.trim);
      }
      m.tri([w / 2, y, -d / 2], [-w / 2, y, -d / 2], [0, y + rise * 0.9, 0], era.wall);
      m.box(0, y + rise * 0.42, hd - 0.01, w * 0.5, 0.16, 0.06, era.trim);
      // columns
      for (const sx of [-1, 1]) {
        m.box(sx * (w / 2 - 0.2), (y - 0.15) / 2, d / 2 + 0.16, 0.2, y - 0.15, 0.2, era.trim);
        m.box(sx * (w / 2 - 0.2), y - 0.16, d / 2 + 0.16, 0.3, 0.12, 0.3, era.trim);
      }
      m.box(0, y - 0.08, 0, w + 0.12, 0.16, d + 0.12, era.trim);
      break;
    }
    case 'deepHip': {
      const rise = 0.85, over = 0.78, hw = w / 2 + over, hd = d / 2 + over, ridgeHalf = hw * 0.3;
      m.quad([-hw, y, hd], [hw, y, hd], [ridgeHalf, y + rise, 0], [-ridgeHalf, y + rise, 0], era.roof, [0, y, 0]);
      m.quad([hw, y, -hd], [-hw, y, -hd], [-ridgeHalf, y + rise, 0], [ridgeHalf, y + rise, 0], era.roof, [0, y, 0]);
      m.tri([hw, y, hd], [hw, y, -hd], [ridgeHalf, y + rise, 0], era.roof2);
      m.tri([-hw, y, -hd], [-hw, y, hd], [-ridgeHalf, y + rise, 0], era.roof2);
      m.box(0, y + rise, 0, ridgeHalf * 2 + 0.2, 0.16, 0.22, era.roof2);
      m.box(0, y - 0.12, hd, hw * 2, 0.2, 0.1, era.trim);
      m.box(0, y - 0.12, -hd, hw * 2, 0.2, 0.1, era.trim);
      // dark timber frame at the top of the wall
      m.box(0, y - 0.02, d / 2 + 0.02, w, 0.16, 0.06, era.trim);
      break;
    }
    case 'falseFront': {
      const rise = 0.6, hw = w / 2 + ov, hd = d / 2 + ov;
      m.quad([-hw, y, hd], [hw, y, hd], [hw, y + rise, 0], [-hw, y + rise, 0], era.roof, [0, y, 0]);
      m.quad([hw, y, -hd], [-hw, y, -hd], [-hw, y + rise, 0], [hw, y + rise, 0], era.roof, [0, y, 0]);
      // tall flat sign board across the front
      const bh = 1.15;
      m.box(0, y + bh / 2, d / 2 + 0.08, w + 0.1, bh, 0.16, era.wall);
      m.box(0, y + bh - 0.12, d / 2 + 0.17, w * 0.7, 0.26, 0.06, era.wall2);
      m.box(0, y + 0.1, d / 2 + 0.17, w + 0.12, 0.1, 0.08, era.trim);
      break;
    }
    case 'decoCrown': {
      m.box(0, y + 0.06, 0, w, 0.12, d, era.roof);
      // stepped setbacks
      const steps = [[0.78, 0.62], [0.52, 0.42], [0.3, 0.26]];
      let cy = y + 0.12;
      for (let i = 0; i < steps.length; i++) {
        const [sw, sd] = steps[i];
        const sh = 0.3 + i * 0.06;
        m.box(0, cy + sh / 2, 0, w * sw, sh, d * sd, era.wall);
        m.box(0, cy + sh - 0.05, 0, w * sw + 0.06, 0.1, d * sd + 0.06, era.trim);
        cy += sh;
      }
      m.box(0, cy + 0.16, 0, 0.16, 0.5, 0.16, era.trim);
      // vertical fluting on the front
      const n = Math.max(2, Math.round(w / 0.7));
      for (let i = 0; i <= n; i++) {
        const x = -w / 2 + (i / n) * w;
        m.box(x, (y - 0.4) / 2, d / 2 + 0.03, 0.07, y - 0.4, 0.06, era.trim);
      }
      break;
    }
    case 'cyberTop':
    default: {
      m.box(0, y + 0.05, 0, w + 0.1, 0.1, d + 0.1, era.roof);
      m.box(0, y + 0.35, 0, w * 0.5, 0.6, d * 0.45, era.wall2);
      m.box(w * 0.28, y + 0.9, -d * 0.22, 0.08, 1.8, 0.08, era.metal || era.trim);
      m.box(w * 0.28, y + 1.7, -d * 0.22, 0.12, 0.08, 1.0, era.trim);
      m.box(-w * 0.22, y + 0.6, d * 0.1, 0.5, 0.5, 0.5, era.wall2);
      m.box(0, y + 0.38, d / 2 - 0.02, w * 0.9, 0.06, 0.06, era.window);
      break;
    }
  }
}

// Low-poly: one simple roof. Two big slopes and two end triangles for a gable,
// four big faces for a hip, one slab for a flat roof.
function lowRoof(m, era, w, d, y) {
  const ov = 0.3, hw = w / 2 + ov, hd = d / 2 + ov;
  const t = era.roofType;
  if (t === 'flat' || t === 'decoCrown' || t === 'cyberTop') {
    m.box(0, y + 0.1, 0, w + ov, 0.2, d + ov, era.roof);
    return;
  }
  if (t === 'curvedHip' || t === 'curvedHipLow' || t === 'deepHip') {
    const rise = t === 'curvedHipLow' ? 0.6 : 0.95;
    const rh = hw * 0.3;
    m.quadN([-hw, y, hd], [hw, y, hd], [rh, y + rise, 0], [-rh, y + rise, 0], era.roof, 0, 1, 0);
    m.quadN([hw, y, -hd], [-hw, y, -hd], [-rh, y + rise, 0], [rh, y + rise, 0], era.roof, 0, 1, 0);
    m.triN([hw, y, hd], [hw, y, -hd], [rh, y + rise, 0], era.roof2, 1, 0, 0);
    m.triN([-hw, y, -hd], [-hw, y, hd], [-rh, y + rise, 0], era.roof2, -1, 0, 0);
    return;
  }
  const rise = t === 'pediment' ? 0.75 : 1.25;
  m.quadN([-hw, y, hd], [hw, y, hd], [hw, y + rise, 0], [-hw, y + rise, 0], era.roof, 0, 1, 0);
  m.quadN([hw, y, -hd], [-hw, y, -hd], [-hw, y + rise, 0], [hw, y + rise, 0], era.roof, 0, 1, 0);
  m.triN([-w / 2, y, d / 2], [w / 2, y, d / 2], [0, y + rise * 0.6, 0], era.wall2, 0, 0, 1);
  m.triN([w / 2, y, -d / 2], [-w / 2, y, -d / 2], [0, y + rise * 0.6, 0], era.wall2, 0, 0, -1);
}

export function addBuilding(m, item, style) {
  // winter: the roof turns white, like snow on it
  const era = item.season === 2 ? { ...item.eraDef, roof: '#e9eff2', roof2: '#d3dde1' } : item.eraDef;
  const { w, d, fh, h: H } = buildingSize(era, style, item.floors);
  const seed = item.seed || 1;
  const r = rng(seed);
  const edited = Array.isArray(item.win);
  m.origin(item.x, 0.02, item.z, item.rot || 0);
  const wall = era.wall;
  const wallCol = r() > 0.72 ? era.wall2 : wall;

  // Chicago neighbourhood houses from the Beverly map (bungalows, two-flats,
  // greystones, cottages, ridge houses, store, church, school). The nine build
  // eras above keep their old shapes.
  if (era.houseType) {
    addChicagoHouse(m, item, era, style, w, d, fh, H, r, seed);
    m.origin(0, 0, 0, 0);
    return;
  }

  if (style.clay) {
    // clay: one soft rounded block, a stepped soft roof, and windows and doors
    // as pressed-in panels. Every edge is bevelled, so no corner is sharp.
    m.rbox(0, H / 2, 0, w, H, d, wallCol, 0.17);
    const cols = Math.max(1, Math.min(3, Math.round(w / 1.6)));
    const gap = w / (cols + 1);
    const winH = Math.min(fh * 0.46, 0.82);
    if (!edited) for (let f = 1; f < item.floors; f++) {
      const y = f * fh + fh * 0.45;
      for (let c = 0; c < cols; c++) {
        const x = -w / 2 + gap * (c + 1);
        m.cpanel(x, y, d / 2, gap * 0.62, winH, era.window, 1, shade(wallCol, -0.26));
        m.cpanel(x, y, -d / 2, gap * 0.62, winH, era.window, -1, shade(wallCol, -0.26));
      }
    }
    if (edited) drawEditedWindows(m, item, era, style, w, d, fh, H);
    const doorW = Math.min(0.9, w * 0.3), doorH = Math.min(fh * 0.86, 1.4);
    m.cpanel(0, doorH / 2 + 0.04, d / 2, doorW, doorH, era.door, 1, shade(wallCol, -0.3));
    // soft roof: two rounded slabs, the top one smaller
    m.rbox(0, H + 0.16, 0, w + 0.36, 0.34, d + 0.36, shade(era.roof, 0.06), 0.15);
    m.rbox(0, H + 0.46, 0, w * 0.72 + 0.18, 0.3, d * 0.72 + 0.18, era.roof2, 0.13);
    m.origin(0, 0, 0, 0);
    return;
  }

  if (style.neon) {
    // neon: a dark silhouette with lit windows and a glowing sign. The wall is a
    // very dark version of the era colour, so the shape still reads against the
    // sky. The glow around a sign is colour painted on the wall, not real light.
    const dark = shade(wallCol, -0.94);
    m.box(0, H / 2, 0, w, H, d, dark);
    const cols = Math.max(1, Math.min(3, Math.round(w / 1.5)));
    const gap = w / (cols + 1);
    const winH = Math.min(fh * 0.46, 0.85);
    const lit = ['#ffe6b0', '#cfe8ff', '#ffd08a'];
    if (!edited) for (let f = 1; f < item.floors; f++) {
      const y = f * fh + fh * 0.45;
      for (let c = 0; c < cols; c++) {
        const x = -w / 2 + gap * (c + 1);
        const on = r() > 0.4;
        const hex = on ? lit[Math.floor(r() * lit.length)] : shade(era.window, -0.75);
        m.box(x, y, d / 2 + 0.02, gap * 0.6, winH, 0.07, hex);
      }
    }
    if (edited) drawEditedWindows(m, item, era, style, w, d, fh, H);
    const doorW = Math.min(0.95, w * 0.3), doorH = Math.min(fh * 0.86, 1.45);
    m.box(0, doorH / 2 + 0.02, d / 2 + 0.02, doorW, doorH, 0.07, shade(era.door, -0.7));
    // glowing sign: two dimmer panels behind it paint the spill on the wall
    const signs = style.neonSigns;
    const sc = signs[Math.floor(r() * signs.length)];
    const sw = Math.min(w * 0.6, 2.0), sh = Math.min(fh * 0.44, 0.62);
    const sy = Math.min(H - 0.45, fh * 1.02);
    m.box(0, sy, d / 2 + 0.02, sw + 0.7, sh + 0.7, 0.03, shade(sc, -0.86));
    m.box(0, sy, d / 2 + 0.05, sw + 0.24, sh + 0.24, 0.03, shade(sc, -0.62));
    m.box(0, sy, d / 2 + 0.08, sw, sh, 0.04, sc);
    if (d > 2.0) {
      const sc2 = signs[(Math.floor(r() * signs.length) + 1) % signs.length];
      const sy2 = Math.min(H - 0.6, fh * 1.6);
      m.box(w / 2 + 0.02, sy2, 0, 0.03, sh * 0.8 + 0.5, sw * 0.5 + 0.5, shade(sc2, -0.85));
      m.box(w / 2 + 0.05, sy2, 0, 0.04, sh * 0.8, sw * 0.5, sc2);
    }
    lowRoof(m, { ...era, roof: shade(era.roof, -0.93), roof2: shade(era.roof2, -0.93), wall2: shade(era.wall2, -0.93) }, w, d, H);
    m.origin(0, 0, 0, 0);
    return;
  }

  if (style.lowpoly) {
    // low-poly: one clean box for the body, flat window panels, a simple roof.
    // No plinth, cornice, trim, awning or columns: fewer sides, sharp corners.
    m.box(0, H / 2, 0, w, H, d, wallCol);
    const cols = Math.max(1, Math.min(3, Math.round(w / 1.7)));
    const gap = w / (cols + 1);
    const winH = Math.min(fh * 0.5, 0.9);
    if (!edited) for (let f = 1; f < item.floors; f++) {
      const y = f * fh + fh * 0.45;
      for (let c = 0; c < cols; c++) {
        const x = -w / 2 + gap * (c + 1);
        m.box(x, y, d / 2 + 0.02, gap * 0.66, winH, 0.08, era.window);
        m.box(x, y, -d / 2 - 0.02, gap * 0.66, winH, 0.08, era.window);
      }
    }
    if (edited) drawEditedWindows(m, item, era, style, w, d, fh, H);
    const doorW = Math.min(0.95, w * 0.3), doorH = Math.min(fh * 0.86, 1.45);
    m.box(0, doorH / 2 + 0.02, d / 2 + 0.02, doorW, doorH, 0.08, era.door);
    lowRoof(m, era, w, d, H);
    m.origin(0, 0, 0, 0);
    return;
  }

  // body, one box per floor so the floor lines read
  for (let f = 0; f < item.floors; f++) {
    const fw = w * (1 + (f === 0 ? 0.03 : 0));
    m.box(0, f * fh + fh / 2, 0, fw, fh, d, f === 0 ? shade(wallCol, -0.04) : wallCol);
    if (f > 0) m.box(0, f * fh, 0, fw + 0.05, 0.07, d + 0.05, era.trim);
  }
  m.box(0, 0.08, 0, w + 0.12, 0.16, d + 0.12, shade(era.trim, -0.1)); // plinth
  m.box(0, H - 0.02, 0, w + 0.06, 0.1, d + 0.06, era.trim); // cornice
  if (style.paper) {
    // card corner posts, like the folded corners of a paper model
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      m.box(sx * (w / 2 - 0.04), H / 2, sz * (d / 2 - 0.04), 0.16, H, 0.16, shade(wallCol, 0.1));
    }
  }
  groundFloor(m, era, style, w, d, fh);
  if (edited) drawEditedWindows(m, item, era, style, w, d, fh, H);
  else windowRow(m, era, style, item.floors, w, d, fh, H, r);

  if (era.id === 'medieval' || era.id === 'west') {
    for (const sx of [-1, 1]) m.box(sx * (w / 2 - 0.08), H / 2, d / 2 - 0.06, 0.12, H, 0.12, era.trim);
  }
  if (era.id === 'greek') {
    // stone courses
    for (let i = 1; i < item.floors; i++) {
      m.box(0, i * fh, d / 2 + 0.02, w, 0.06, 0.04, shade(era.trim, 0.1));
    }
  }
  if (era.id === 'japan') {
    m.box(0, fh * 0.98, d / 2 + 0.03, w + 0.04, 0.1, 0.06, era.trim);
    m.box(0, 0.4, d / 2 + 0.03, w, 0.1, 0.06, era.trim);
  }
  roof(m, era, style, w, d, H, seed);
  m.origin(0, 0, 0, 0);
}

// ---- small props ---------------------------------------------------------

// Four kinds of tree. Each form is a trunk plus a crown of separate pieces,
// so no tree is one flat shape seen from behind.
export const TREE_FORMS = ['round', 'wide', 'pine', 'shrub'];
export const TREE_SIZE = {
  // height and width of the whole tree at scale 1, for the near shape and the far strips
  round: { h: 3.5, w: 1.9 },
  wide: { h: 2.4, w: 3.2 },
  pine: { h: 3.8, w: 2.1 },
  shrub: { h: 1.35, w: 1.5 },
};
export const REAL_TREE_SIZE = {
  // Realistic trees are three clearly different street kinds: a big old shade
  // tree, a medium round tree and a thin young tree.
  wide: { h: 5.8, w: 5.0 },
  round: { h: 4.3, w: 3.3 },
  pine: { h: 3.3, w: 1.6 },
};
export function realTreeSize(form, scale = 1) {
  const m = REAL_TREE_SIZE[form] || REAL_TREE_SIZE.round;
  return { h: m.h * scale, w: m.w * scale };
}

// Season patches change the leaves of a tree or a bush: warm orange, red and
// brown in autumn, dark and thin in winter, fresh green in spring. The colours
// still go through the art style, so every style keeps its own look.
const SEASON_LEAF = {
  1: ['#c07a2e', '#a8452a', '#8f6a2a'],   // autumn
  2: ['#5c6b5e', '#4a5a4e', '#6b7a6c'],   // winter
  3: ['#6fbf4a', '#8ad35c', '#4fa83c'],   // spring
};

function leafColour(style, item) {
  const pal = SEASON_LEAF[item.season];
  const list = pal || style.leaf;
  return list[Math.abs(Math.floor(item.seed || 0)) % list.length];
}

// Winter: a small white cap on the crown, so the top of a tree reads as snow.
export function addSnow(m, item, style) {
  const s = item.scale || 1;
  const form = item.form || 'pine';
  if (style && style.realistic) {
    const size = realTreeSize(form, s);
    m.origin(item.x, 0, item.z, item.rot || 0);
    m.sphere(0, size.h * 0.93, 0, size.w * 0.26, '#eef3f5', 6, 3, 0.4);
    m.origin(0, 0, 0, 0);
    return;
  }
  const size = TREE_SIZE[form] || TREE_SIZE.round;
  const r = (form === 'wide' ? 0.66 : form === 'shrub' ? 0.4 : 0.52) * s;
  m.origin(item.x, 0, item.z, item.rot || 0);
  m.sphere(0, size.h * s * 0.84, 0, r, '#eef3f5', 7, 3, 0.4);
  m.origin(0, 0, 0, 0);
}

// Realistic tree: tapered trunk and root flare, thick branches that leave the
// trunk and end inside the crown lumps, and 5 to 8 rounded lumps. Leaf tile
// (realSurf 9) and bark tile (realSurf 10) give the surfaces detail; aLight from
// the pass 4 bake lights the sun side and darkens the underside and the base.
function addRealTree(m, item, style, form, s, leaf) {
  const rnd = (n) => {
    const v = Math.sin(item.x * 12.9898 + item.z * 78.233 + (item.seed || 0) * 37.719 + n * 19.19) * 43758.5453;
    return v - Math.floor(v);
  };
  const kind = form === 'wide' ? 'wide' : form === 'pine' ? 'pine' : 'round';
  const cfg = kind === 'wide' ? {
    trunkR: 0.34, trunkTop: 0.16, trunkH: 3.15, seg: 6,
    lumps: [
      [0, 4.55, 0, 1.55, 1.25, 1.50],
      [1.35, 4.10, 0.20, 1.15, 1.05, 1.20],
      [-1.35, 4.15, -0.20, 1.15, 1.05, 1.20],
      [0.25, 4.00, 1.35, 1.15, 1.00, 1.05],
      [-0.25, 3.90, -1.35, 1.15, 1.00, 1.05],
      [1.15, 3.35, -0.85, 0.95, 0.85, 0.95],
      [-1.15, 3.35, 0.85, 0.95, 0.85, 0.95],
      [0.10, 3.25, 0.30, 1.00, 0.85, 1.00],
    ],
    branches: [[1, 2.25, 0.14], [2, 2.45, 0.15], [3, 2.70, 0.13], [4, 2.92, 0.12]],
  } : kind === 'round' ? {
    trunkR: 0.20, trunkTop: 0.10, trunkH: 2.25, seg: 6,
    lumps: [
      [0, 3.35, 0, 1.05, 0.95, 1.00],
      [0.85, 3.05, 0.15, 0.80, 0.75, 0.80],
      [-0.85, 3.10, -0.15, 0.82, 0.75, 0.80],
      [0.25, 2.95, 0.85, 0.78, 0.70, 0.72],
      [-0.20, 2.85, -0.85, 0.78, 0.70, 0.72],
      [0.55, 2.55, -0.45, 0.65, 0.60, 0.65],
      [-0.50, 2.60, 0.50, 0.65, 0.60, 0.65],
    ],
    branches: [[1, 1.55, 0.075], [2, 1.75, 0.075], [3, 1.95, 0.065]],
  } : {
    trunkR: 0.085, trunkTop: 0.045, trunkH: 1.55, seg: 5,
    lumps: [
      [0, 2.75, 0, 0.50, 0.55, 0.50],
      [0.32, 2.35, 0.12, 0.45, 0.45, 0.45],
      [-0.30, 2.30, -0.12, 0.45, 0.45, 0.45],
      [0.25, 1.95, -0.22, 0.42, 0.40, 0.42],
      [-0.22, 1.90, 0.25, 0.42, 0.40, 0.42],
    ],
    branches: [[1, 1.20, 0.035], [2, 1.35, 0.032]],
  };
  const tr = cfg.trunkR * s, tt = cfg.trunkTop * s, th = cfg.trunkH * s;
  // bark surface tag 10; the root flare is darker, and the baked ground light
  // darkens the foot of the trunk further
  m.realSurf = 10;
  m.cylinder(0, 0, 0, tr * 1.22, 0.34 * s, cfg.seg, shade(style.trunk, -0.16), tr);
  m.cylinder(0, 0.30 * s, 0, tr, th - 0.30 * s, cfg.seg, style.trunk, tt);
  for (const [li, y, br] of cfg.branches) {
    const L = cfg.lumps[li];
    m.branch(0, y * s, 0, L[0] * s, L[1] * s, L[2] * s,
      br * s, br * 0.45 * s, style.trunk, 5);
  }
  m.swing = 0.022 * s;
  m.swingY = th * 0.75;
  m.realSurf = 9;
  // Deepen the style leaf colour toward fresh green so the crowns do not read
  // chalky under the strong Realistic daylight; autumn/spring stay warm/bright.
  const lh = leaf.replace('#', '').slice(0, 6);
  const lr = parseInt(lh.slice(0, 2), 16), lg = parseInt(lh.slice(2, 4), 16), lb = parseInt(lh.slice(4, 6), 16);
  const gc = (v, f) => Math.max(0, Math.min(255, Math.round(v * f))).toString(16).padStart(2, '0');
  const green = '#' + gc(lr, 0.66) + gc(lg, 0.96) + gc(lb, 0.50);
  const colors = [shade(green, -0.05), shade(green, 0.08), shade(green, -0.15)];
  for (let i = 0; i < cfg.lumps.length; i++) {
    const L = cfg.lumps[i];
    const jx = (rnd(i * 5 + 1) - 0.5) * 0.32 * s;
    const jy = (rnd(i * 5 + 2) - 0.5) * 0.34 * s;
    const jz = (rnd(i * 5 + 3) - 0.5) * 0.32 * s;
    const rf = 0.88 + rnd(i * 5 + 4) * 0.26;
    const ryf = 0.88 + rnd(i * 5 + 5) * 0.26;
    const seed = Math.floor(rnd(i * 7 + 9) * 1000) + i * 13;
    const yaw = rnd(i * 9 + 11) * Math.PI * 2;
    const hex = colors[Math.floor(rnd(i * 3 + 17) * 3) % 3];
    // Thin young tree: build all 5 lumps (same vertices for baked light and old
    // saves) but draw only the top 3, so the crown is cheaper everywhere.
    const prevSkip = m.skipIdx;
    if (kind === 'pine' && i >= 3) m.skipIdx = true;
    m.lump(L[0] * s + jx, L[1] * s + jy, L[2] * s + jz,
      L[3] * s * rf, L[4] * s * ryf, L[5] * s * rf, hex, 5, 2, seed, 0.13, yaw);
    m.skipIdx = prevSkip;
  }
  m.swing = 0;
  m.realSurf = 0;
}

// Paper: the outline of one cut card. A leaf layer is a flat card of this shape.
function cardPts(r, rot, dx, dz, squash, sides) {
  const out = [];
  const n = sides || 6;
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * Math.PI * 2;
    out.push([dx + Math.cos(a) * r, dz + Math.sin(a) * r * squash]);
  }
  return out;
}

export function addTree(m, item, style) {
  // winter trees are thinner: the whole tree shrinks a little
  const s = (item.scale || 1) * (item.season === 2 ? 0.82 : 1);
  const form = item.form || 'pine';
  const leaf = leafColour(style, item);
  const leaf2 = shade(leaf, 0.12);
  const leaf3 = shade(leaf, -0.1);
  m.origin(item.x, 0, item.z, item.rot || 0);
  if (style.realistic) {
    addRealTree(m, item, style, form, item.scale || 1, leaf);
    m.origin(0, 0, 0, 0);
    return;
  }
  // the crown bends in the wind, the trunk barely moves
  const sway = 0.026;

  if (style.clay) {
    // clay: a soft rounded trunk and a few rounded blobs for the crown, each
    // blob with a small thumb dent
    m.swing = 0.02; m.swingY = 0.9 * s;
    if (form === 'wide') {
      m.cylinder(0, 0, 0, 0.16 * s, 1.05 * s, 8, style.trunk, 0.12 * s);
      m.csphere(0, 1.45 * s, 0, 1.25 * s, leaf, 10, 5, 0.62, 0.08, [0.5, 0.8, 0.3]);
      m.csphere(0.75 * s, 1.3 * s, 0.3 * s, 0.78 * s, leaf2, 8, 4, 0.66, 0.08, [-0.6, 0.7, 0.4]);
      m.csphere(-0.7 * s, 1.35 * s, -0.32 * s, 0.8 * s, leaf3, 8, 4, 0.6, 0.08, [0.3, 0.9, -0.3]);
    } else if (form === 'pine') {
      m.cylinder(0, 0, 0, 0.13 * s, 1.3 * s, 8, style.trunk, 0.09 * s);
      m.csphere(0, 1.45 * s, 0, 1.0 * s, leaf, 8, 4, 0.6, 0.08, [0.4, 0.9, 0.2]);
      m.csphere(0, 2.15 * s, 0, 0.78 * s, leaf2, 8, 4, 0.6, 0.08, [-0.5, 0.8, 0.3]);
      m.csphere(0, 2.8 * s, 0, 0.55 * s, leaf3, 7, 3, 0.62, 0.06, [0.3, 0.9, -0.3]);
    } else if (form === 'shrub') {
      m.cylinder(0, 0, 0, 0.1 * s, 0.42 * s, 7, style.trunk, 0.07 * s);
      m.csphere(0, 0.66 * s, 0, 0.62 * s, leaf, 8, 4, 0.85, 0.1, [0.4, 0.8, 0.4]);
      m.csphere(0.34 * s, 0.55 * s, 0.16 * s, 0.44 * s, leaf2, 7, 3, 0.9, 0.08, [-0.5, 0.8, 0.2]);
      m.csphere(-0.32 * s, 0.6 * s, -0.12 * s, 0.42 * s, leaf3, 7, 3, 0.9, 0.08, [0.3, 0.8, -0.5]);
    } else {
      m.cylinder(0, 0, 0, 0.15 * s, 1.85 * s, 8, style.trunk, 0.1 * s);
      m.swingY = 1.0 * s;
      m.csphere(0, 2.25 * s, 0, 0.92 * s, leaf, 10, 5, 1, 0.09, [0.5, 0.8, 0.3]);
      m.csphere(0.55 * s, 1.95 * s, 0.22 * s, 0.66 * s, leaf2, 8, 4, 1, 0.08, [-0.6, 0.7, 0.4]);
      m.csphere(-0.5 * s, 2.0 * s, -0.2 * s, 0.68 * s, leaf3, 8, 4, 1, 0.08, [0.3, 0.9, -0.3]);
      m.csphere(0.05 * s, 2.95 * s, -0.05 * s, 0.7 * s, leaf2, 8, 4, 1, 0.08, [-0.4, 0.8, 0.4]);
    }
    m.swing = 0;
    m.origin(0, 0, 0, 0);
    return;
  }

  if (style.lowpoly) {
    // low-poly: a thin angular trunk and one or two crowns of big flat triangles
    m.swing = 0.02; m.swingY = 0.9 * s;
    if (form === 'round') {
      m.cylinder(0, 0, 0, 0.13 * s, 1.7 * s, 4, style.trunk, 0.08 * s);
      m.shard(0, 2.2 * s, 0, 1.0 * s, 1.3 * s, leaf, 5, 1, 0.3);
      m.shard(0.1 * s, 3.05 * s, -0.05 * s, 0.58 * s, 0.8 * s, leaf2, 4, 1, 0.9);
    } else if (form === 'wide') {
      m.cylinder(0, 0, 0, 0.14 * s, 1.15 * s, 4, style.trunk, 0.09 * s);
      m.shard(0, 1.55 * s, 0, 1.25 * s, 0.95 * s, leaf, 6, 1, 0.2);
      m.shard(0.85 * s, 1.4 * s, 0.2 * s, 0.66 * s, 0.72 * s, leaf2, 5, 1, 0.6);
      m.shard(-0.8 * s, 1.45 * s, -0.2 * s, 0.68 * s, 0.72 * s, leaf3, 5, 1, 1.1);
    } else if (form === 'pine') {
      m.cylinder(0, 0, 0, 0.11 * s, 1.25 * s, 4, style.trunk, 0.07 * s);
      m.cone(0, 1.0 * s, 0, 1.05 * s, 1.5 * s, 5, leaf);
      m.cone(0, 2.0 * s, 0, 0.78 * s, 1.25 * s, 5, leaf2);
      m.cone(0, 2.95 * s, 0, 0.5 * s, 1.0 * s, 5, leaf3);
    } else {
      m.cylinder(0, 0, 0, 0.09 * s, 0.4 * s, 4, style.trunk, 0.06 * s);
      m.shard(0, 0.66 * s, 0, 0.6 * s, 0.56 * s, leaf, 5, 1, 0.4);
    }
    m.swing = 0;
    m.origin(0, 0, 0, 0);
    return;
  }

  if (style.paper) {
    // paper: a card trunk and two or three flat leaf cards, each offset a little
    const th = 0.09;
    m.swing = 0.018; m.swingY = 0.9 * s;
    if (form === 'round') {
      m.box(0, 0.58 * s, 0, 0.22 * s, 1.16 * s, 0.22 * s, style.trunk);
      m.prism(cardPts(0.82 * s, 0.1, 0.04 * s, 0, 0.82), 1.85 * s, th, leaf);
      m.prism(cardPts(0.66 * s, -0.22, -0.12 * s, 0.1 * s, 0.86), 2.4 * s, th, leaf2);
      m.prism(cardPts(0.46 * s, 0.35, 0.06 * s, -0.06 * s, 0.9), 2.9 * s, th, leaf3);
    } else if (form === 'wide') {
      m.box(0, 0.48 * s, 0, 0.26 * s, 0.96 * s, 0.26 * s, style.trunk);
      m.prism(cardPts(1.2 * s, 0.05, 0, 0.05 * s, 0.62), 1.15 * s, th, leaf);
      m.prism(cardPts(0.95 * s, 0.42, 0.1 * s, -0.08 * s, 0.6), 1.62 * s, th, leaf2);
      m.prism(cardPts(0.66 * s, -0.3, -0.08 * s, 0.06 * s, 0.64), 2.05 * s, th, leaf3);
    } else if (form === 'shrub') {
      m.box(0, 0.25 * s, 0, 0.16 * s, 0.5 * s, 0.16 * s, style.trunk);
      m.prism(cardPts(0.55 * s, 0.2, 0, 0, 0.8), 0.62 * s, th, leaf);
      m.prism(cardPts(0.38 * s, -0.4, 0.1 * s, -0.05 * s, 0.85), 0.92 * s, th, leaf2);
    } else {
      m.box(0, 0.5 * s, 0, 0.2 * s, 1.0 * s, 0.2 * s, style.trunk);
      m.prism(cardPts(0.95 * s, 0.15, 0, 0, 0.66), 1.35 * s, th, leaf);
      m.prism(cardPts(0.72 * s, -0.35, 0.05 * s, 0.04 * s, 0.7), 2.0 * s, th, leaf2);
      m.prism(cardPts(0.5 * s, 0.5, -0.04 * s, -0.04 * s, 0.72), 2.6 * s, th, leaf3);
    }
    m.swing = 0;
    m.origin(0, 0, 0, 0);
    return;
  }

  if (style.blocky) {
    // pixel: stacked blocks, one pile per form
    if (form === 'round') {
      m.box(0, 0.7 * s, 0, 0.3 * s, 1.4 * s, 0.3 * s, style.trunk);
      m.swing = sway; m.swingY = 1.2 * s;
      m.box(0, 1.95 * s, 0, 1.35 * s, 1.5 * s, 1.35 * s, leaf);
      m.box(0.28 * s, 2.0 * s, 0.1 * s, 0.7 * s, 1.1 * s, 0.7 * s, leaf2);
      m.box(0, 2.9 * s, 0, 0.8 * s, 0.6 * s, 0.8 * s, leaf3);
    } else if (form === 'wide') {
      m.box(0, 0.45 * s, 0, 0.34 * s, 0.9 * s, 0.34 * s, style.trunk);
      m.swing = sway; m.swingY = 0.8 * s;
      m.box(0, 1.25 * s, 0, 2.6 * s, 0.9 * s, 2.0 * s, leaf);
      m.box(0.5 * s, 1.25 * s, 0.3 * s, 1.1 * s, 0.7 * s, 0.9 * s, leaf2);
      m.box(0, 1.85 * s, 0, 1.2 * s, 0.5 * s, 1.0 * s, leaf3);
    } else if (form === 'shrub') {
      m.box(0, 0.25 * s, 0, 0.22 * s, 0.5 * s, 0.22 * s, style.trunk);
      m.swing = sway; m.swingY = 0.3 * s;
      m.box(0, 0.65 * s, 0, 1.2 * s, 0.7 * s, 1.1 * s, leaf);
      m.box(0.3 * s, 0.9 * s, 0.1 * s, 0.6 * s, 0.4 * s, 0.6 * s, leaf2);
    } else {
      m.box(0, 0.5 * s, 0, 0.26 * s, 1.0 * s, 0.26 * s, style.trunk);
      m.swing = sway; m.swingY = 0.9 * s;
      m.box(0, 1.45 * s, 0, 1.6 * s, 0.8 * s, 1.6 * s, leaf);
      m.box(0, 2.15 * s, 0, 1.15 * s, 0.7 * s, 1.15 * s, leaf2);
      m.box(0, 2.8 * s, 0, 0.7 * s, 0.6 * s, 0.7 * s, leaf3);
    }
    m.swing = 0;
    m.origin(0, 0, 0, 0);
    return;
  }

  if (form === 'wide') {
    m.cylinder(0, 0, 0, 0.15 * s, 1.05 * s, 6, style.trunk);
    m.swing = sway; m.swingY = 0.8 * s;
    m.sphere(0, 1.45 * s, 0, 1.25 * s, leaf, 8, 4, 0.62);
    m.sphere(0.75 * s, 1.3 * s, 0.3 * s, 0.78 * s, leaf2, 7, 3, 0.66);
    m.sphere(-0.7 * s, 1.35 * s, -0.32 * s, 0.8 * s, leaf3, 7, 3, 0.6);
    m.sphere(0.1 * s, 2.0 * s, -0.05 * s, 0.72 * s, leaf2, 7, 3, 0.7);
  } else if (form === 'pine') {
    m.cylinder(0, 0, 0, 0.12 * s, 1.3 * s, 6, style.trunk);
    m.swing = sway; m.swingY = 0.9 * s;
    m.cone(0, 1.05 * s, 0, 1.05 * s, 1.4 * s, 8, leaf);
    m.cone(0, 2.0 * s, 0, 0.8 * s, 1.2 * s, 8, leaf2);
    m.cone(0, 2.9 * s, 0, 0.52 * s, 1.0 * s, 8, leaf3);
  } else if (form === 'shrub') {
    m.cylinder(0, 0, 0, 0.1 * s, 0.42 * s, 5, style.trunk);
    m.swing = sway; m.swingY = 0.2 * s;
    m.sphere(0, 0.66 * s, 0, 0.62 * s, leaf, 8, 3, 0.9);
    m.sphere(0.34 * s, 0.55 * s, 0.16 * s, 0.44 * s, leaf2, 7, 3);
    m.sphere(-0.32 * s, 0.6 * s, -0.12 * s, 0.42 * s, leaf3, 7, 3);
  } else {
    // tall round leafy tree: a trunk and a crown of separate round clumps
    m.cylinder(0, 0, 0, 0.14 * s, 1.85 * s, 6, style.trunk);
    m.swing = sway; m.swingY = 1.1 * s;
    m.sphere(0, 2.25 * s, 0, 0.92 * s, leaf, 8, 4);
    m.sphere(0.55 * s, 1.95 * s, 0.22 * s, 0.66 * s, leaf2, 7, 3);
    m.sphere(-0.5 * s, 2.0 * s, -0.2 * s, 0.68 * s, leaf3, 7, 3);
    m.sphere(0.05 * s, 2.95 * s, -0.05 * s, 0.7 * s, leaf2, 7, 3);
    m.sphere(-0.1 * s, 2.6 * s, 0.45 * s, 0.5 * s, leaf, 6, 3);
  }
  m.swing = 0;
  m.origin(0, 0, 0, 0);
}

export function addBush(m, item, style) {
  const s = item.scale || 1;
  const leaf = leafColour(style, item);
  m.origin(item.x, 0, item.z, 0);
  if (style.clay) {
    // clay: two small rounded blobs, each with a dent
    m.csphere(0, 0.34 * s, 0, 0.46 * s, leaf, 8, 4, 0.85, 0.1, [0.4, 0.8, 0.4]);
    m.csphere(0.3 * s, 0.26 * s, 0.1 * s, 0.32 * s, shade(leaf, 0.1), 7, 3, 1, 0.08, [-0.5, 0.7, 0.4]);
    m.origin(0, 0, 0, 0);
    return;
  }
  if (style.lowpoly) {
    // low-poly: one small angular lump
    m.shard(0, 0.42 * s, 0, 0.55 * s, 0.42 * s, leaf, 5, 1, 0.3);
    m.origin(0, 0, 0, 0);
    return;
  }
  if (style.paper) {
    // paper: two small cards, one on top of the other
    m.prism(cardPts(0.55 * s, 0.1, 0, 0, 0.8), 0.34 * s, 0.08, leaf);
    m.prism(cardPts(0.36 * s, -0.5, 0.08 * s, -0.04 * s, 0.85), 0.56 * s, 0.08, shade(leaf, 0.12));
    m.origin(0, 0, 0, 0);
    return;
  }
  if (style.flat) {
    m.sphere(0, 0.34 * s, 0, 0.46 * s, leaf, 7, 3);
    m.sphere(0.3 * s, 0.26 * s, 0.1 * s, 0.32 * s, shade(leaf, 0.1), 6, 3);
  } else if (style.blocky) {
    m.box(0, 0.25 * s, 0, 0.8 * s, 0.5 * s, 0.8 * s, leaf);
    m.box(0.1 * s, 0.55 * s, 0, 0.45 * s, 0.25 * s, 0.45 * s, shade(leaf, 0.12));
  } else {
    m.cone(0, 0, 0, 0.5 * s, 0.6 * s, 5, leaf);
    m.cone(0.24 * s, 0, 0.1 * s, 0.34 * s, 0.42 * s, 5, shade(leaf, -0.08));
  }
  m.origin(0, 0, 0, 0);
}

export function addRock(m, item, style) {
  const s = item.scale || 1;
  m.origin(item.x, 0, item.z, item.rot || 0);
  if (style.clay) {
    // clay: soft rounded lumps, never shards; the size slider still scales them
    m.csphere(0, 0.2 * s, 0, 0.42 * s, style.rock, 8, 4, 0.6, 0.075, [0.4, 0.85, 0.3]);
    m.csphere(0.24 * s, 0.13 * s, 0.1 * s, 0.25 * s, shade(style.rock, -0.12), 7, 3, 0.62, 0.1, [-0.5, 0.8, 0.3]);
    m.origin(0, 0, 0, 0);
    return;
  }
  if (style.lowpoly) {
    // low-poly: sharp shards, scaled by the size slider
    m.shard(0, 0.22 * s, 0, 0.5 * s, 0.3 * s, style.rock, 4, 0.85, 0.4);
    m.shard(0.3 * s, 0.14 * s, 0.12 * s, 0.26 * s, 0.2 * s, shade(style.rock, -0.14), 4, 0.9, 1.0);
    m.origin(0, 0, 0, 0);
    return;
  }
  if (style.paper) {
    // paper: a low flat lump with sharp corners, and a small card on top
    const lump = [[-0.44, -0.3], [0.08, -0.42], [0.46, -0.06], [0.31, 0.34], [-0.18, 0.4], [-0.46, 0.12]];
    m.prism(lump.map(([x, z]) => [x * s, z * s]), 0.13 * s, 0.2 * s, style.rock);
    m.prism(lump.map(([x, z]) => [x * s * 0.55 + 0.1 * s, z * s * 0.55 + 0.04 * s]), 0.29 * s, 0.16 * s, shade(style.rock, 0.12));
    m.origin(0, 0, 0, 0);
    return;
  }
  if (style.blocky) {
    m.box(0, 0.2 * s, 0, 0.7 * s, 0.4 * s, 0.6 * s, style.rock);
    m.box(0.2 * s, 0.42 * s, 0.05 * s, 0.35 * s, 0.28 * s, 0.36 * s, shade(style.rock, 0.12));
  } else {
    m.sphere(0, 0.18 * s, 0, 0.42 * s, style.rock, 5, 3);
    m.sphere(0.24 * s, 0.12 * s, 0.1 * s, 0.24 * s, shade(style.rock, -0.12), 5, 3);
  }
  m.origin(0, 0, 0, 0);
}

export function addLamp(m, item, style) {
  m.origin(item.x, 0, item.z, item.rot || 0);
  const post = style.metal;
  if (style.clay) {
    // clay: a rounded base, a soft round post and a pillowed lantern
    m.rbox(0, 0.07, 0, 0.36, 0.14, 0.36, post, 0.06);
    m.cylinder(0, 0.12, 0, 0.075, 2.05, 8, post, 0.06);
    m.rbox(0, 2.28, 0, 0.36, 0.34, 0.36, '#ffe6a8', 0.1);
    m.rbox(0, 2.5, 0, 0.46, 0.1, 0.46, post, 0.05);
    m.origin(0, 0, 0, 0);
    return;
  }
  if (style.neon) {
    // neon: a dark post with a warm lantern; the pool on the ground is painted
    m.box(0, 0.06, 0, 0.3, 0.12, 0.3, post);
    m.cylinder(0, 0.1, 0, 0.06, 2.1, 6, post);
    m.box(0, 2.3, 0, 0.34, 0.34, 0.34, '#ffd9a0');
    m.box(0, 2.52, 0, 0.44, 0.08, 0.44, post);
    m.origin(0, 0, 0, 0);
    return;
  }
  if (style.lowpoly) {
    // low-poly: a four-sided post and a sharp lantern
    m.box(0, 0.06, 0, 0.3, 0.12, 0.3, post);
    m.cylinder(0, 0.1, 0, 0.07, 2.1, 4, post);
    m.shard(0, 2.35, 0, 0.22, 0.26, style.wet ? '#ffd9a0' : '#ffeeb0', 4, 1, 0.78);
    m.box(0, 2.62, 0, 0.3, 0.08, 0.3, post);
    m.origin(0, 0, 0, 0);
    return;
  }
  if (style.paper) {
    // paper: a square card post with a lantern card and a folded cap
    m.box(0, 0.05, 0, 0.34, 0.1, 0.34, post);
    m.box(0, 1.05, 0, 0.14, 2.0, 0.14, post);
    m.box(0, 2.2, 0, 0.4, 0.28, 0.4, shade(post, 0.42));
    m.box(0, 2.4, 0, 0.5, 0.08, 0.5, post);
    m.origin(0, 0, 0, 0);
    return;
  }
  m.box(0, 0.06, 0, 0.34, 0.12, 0.34, post);
  m.cylinder(0, 0.1, 0, 0.06, 2.1, 6, post);
  const lightHex = style.wet ? '#ffd9a0' : style.flat ? '#fff0a8' : '#ffe9b8';
  m.box(0, 2.3, 0, 0.34, 0.34, 0.34, lightHex);
  m.box(0, 2.52, 0, 0.44, 0.08, 0.44, post);
  if (style.flat) m.box(0, 2.65, 0, 0.2, 0.12, 0.2, post);
  m.origin(0, 0, 0, 0);
}

export function addBench(m, item, style) {
  const s = item.scale || 1;
  m.origin(item.x, 0, item.z, item.rot || 0);
  const wood = style.wood;
  if (style.clay) {
    // clay: soft rounded seat, back and legs
    m.rbox(0, 0.42 * s, 0, 1.3 * s, 0.16, 0.46 * s, wood, 0.07);
    m.rbox(0, 0.68 * s, -0.18 * s, 1.3 * s, 0.36 * s, 0.14, wood, 0.07);
    for (const sx of [-1, 1]) m.rbox(sx * 0.55 * s, 0.2 * s, 0, 0.14, 0.4 * s, 0.4 * s, style.metal, 0.05);
    m.origin(0, 0, 0, 0);
    return;
  }
  if (style.paper) {
    // paper: one seat card, one back card, two legs
    m.box(0, 0.42 * s, 0, 1.3 * s, 0.12, 0.44 * s, wood);
    m.box(0, 0.66 * s, -0.17 * s, 1.3 * s, 0.34 * s, 0.1, wood);
    for (const sx of [-1, 1]) m.box(sx * 0.55 * s, 0.2 * s, 0, 0.12, 0.4 * s, 0.4 * s, style.metal);
    m.origin(0, 0, 0, 0);
    return;
  }
  m.box(0, 0.42 * s, 0, 1.3 * s, 0.1, 0.42 * s, wood);
  m.box(0, 0.66 * s, -0.18 * s, 1.3 * s, 0.32 * s, 0.08, wood);
  for (const sx of [-1, 1]) {
    m.box(sx * 0.55 * s, 0.2 * s, 0, 0.1, 0.4 * s, 0.36 * s, style.metal);
  }
  m.origin(0, 0, 0, 0);
}

// One strip of wall or fence. widthCells is the number of wall cells across
// the strip (1 to 6); for 1 the piece is exactly the old single wall. A strip
// two cells or wider that passes over water or road is a bridge: a deck a
// little above the road, two low side walls at wall height, and a pier or two.
// The space under the deck stays open, so road and water carry on below it.
export function addWallSegment(m, x, z, axis, kind, style, widthCells, bridge, pier) {
  const wc = Math.max(1, widthCells || 1);
  const span = 0.25 * (wc + 1);     // across the strip: one cell per width, plus the old overhang
  const pc = (wc - 1) * 0.125;      // strip centre, measured from its first cell
  const A = axis === 0;
  // P: one piece, given its place along the wall and across the wall
  const P = (along, across, y, la, sc, sy, hex, bev) => {
    if (A) m.box(along, y, across, la, sy, sc, hex);
    else m.box(across, y, along, sc, sy, la, hex);
    void bev;
  };
  const R = (along, across, y, la, sc, sy, hex, bev) => {
    if (A) m.rbox(along, y, across, la, sy, sc, hex, bev);
    else m.rbox(across, y, along, sc, sy, la, hex, bev);
  };
  const wallHex = style.clay ? '#d9b99d' : style.wet ? '#6a6a63' : style.flat ? '#e2dccb' : '#8a8c85';
  m.origin(x, 0, z, 0);
  if (kind === 'fence') {
    const postHex = style.wood;
    if (style.clay) {
      // clay: rounded posts and rails, each at least one line thick
      R(0.25, pc, 0.34, 0.09, 0.09, 0.62, postHex, 0.03);
      R(0.25, pc, 0.46, 0.07, span, 0.1, postHex, 0.03);
      R(0.25, pc, 0.26, 0.07, span, 0.1, postHex, 0.03);
    } else {
      P(0.25, pc, 0.34, 0.06, 0.06, 0.62, postHex);
      P(0.25, pc, 0.46, 0.02, span, 0.05, postHex);
      P(0.25, pc, 0.26, 0.02, span, 0.05, postHex);
    }
  } else if (bridge) {
    const deckHex = shade(wallHex, 0.08), sideHex = wallHex, pierHex = shade(wallHex, -0.14);
    if (style.clay) {
      R(0.25, pc, 0.42, 0.3, span, 0.12, deckHex, 0.05);
      for (const s of [-1, 1]) R(0.25, pc + s * (span / 2 - 0.06), 0.72, 0.26, 0.12, 0.48, sideHex, 0.04);
      if (pier) R(0.25, pc, 0.18, 0.24, Math.min(0.55, span * 0.6), 0.36, pierHex, 0.05);
    } else {
      P(0.25, pc, 0.42, 0.3, span, 0.12, deckHex);
      for (const s of [-1, 1]) P(0.25, pc + s * (span / 2 - 0.06), 0.72, 0.26, 0.12, 0.48, sideHex);
      if (pier) P(0.25, pc, 0.18, 0.24, Math.min(0.55, span * 0.6), 0.36, pierHex);
    }
  } else if (style.clay) {
    // clay: a soft rounded wall with a rounded cap
    R(0.25, pc, 0.46, 0.3, span, 0.92, wallHex, 0.09);
    R(0.25, pc, 0.97, 0.38, span + 0.06, 0.12, shade(wallHex, -0.1), 0.05);
  } else {
    P(0.25, pc, 0.48, 0.26, span, 0.96, wallHex);
    P(0.25, pc, 0.99, 0.32, span, 0.08, shade(wallHex, -0.12));
  }
  m.origin(0, 0, 0, 0);
}

// One bridge span: a deck at a steady height, low sides along every open
// edge, a landing and a stone abutment at each bank end, and a pier or two.
// The cells are global ground cells; the deck is built cell by cell, so two
// cells share an edge exactly and a bend follows the drawn line.
export function addBridge(m, cells, style) {
  const set = new Set(cells.map((c) => c.gx + ',' + c.gz));
  const has = (gx, gz) => set.has(gx + ',' + gz);
  const at = new Map(cells.map((c) => [c.gx + ',' + c.gz, c]));
  const wallHex = style.clay ? '#d9b99d' : style.wet ? '#6a6a63' : style.flat ? '#e2dccb' : '#8a8c85';
  const deckHex = shade(wallHex, 0.08);
  const sideHex = wallHex;
  const pierHex = shade(wallHex, -0.14);
  const postHex = shade(wallHex, -0.05);
  const stoneHex = shade(wallHex, -0.2);
  const OVER = 0.125, TOP = 0.46, TH = 0.10, RAIL_H = 0.30, RAIL_T = 0.06, POST = 0.07;
  const posts = new Set();
  const post = (x, z, h, s) => {
    const k = x.toFixed(3) + ',' + z.toFixed(3) + ',' + h.toFixed(2) + ',' + s.toFixed(2);
    if (posts.has(k)) return;
    posts.add(k);
    m.box(x, TOP + h / 2, z, s, h, s, postHex);
  };
  const rail = (x, z, sx, sz) => {
    m.box(x, TOP + RAIL_H / 2, z, sx, RAIL_H, sz, sideHex);
  };
  const landing = (x, z, sx, sz) => {
    m.box(x, TOP - 0.04, z, sx, 0.08, sz, deckHex);
    m.box(x, (TOP - 0.04) / 2, z, Math.max(0.26, sx * 0.9), TOP - 0.04, Math.max(0.26, sz * 0.9), stoneHex);
  };
  for (const c of cells) {
    const x = (c.gx + 0.5) * CELL - HALF;
    const z = (c.gz + 0.5) * CELL - HALF;
    const x0 = x - CELL / 2, x1 = x + CELL / 2, z0 = z - CELL / 2, z1 = z + CELL / 2;
    const left = !has(c.gx - 1, c.gz), right = !has(c.gx + 1, c.gz);
    const front = !has(c.gx, c.gz - 1), back = !has(c.gx, c.gz + 1);
    const ex0 = x0 - (left ? OVER : 0), ex1 = x1 + (right ? OVER : 0);
    const ez0 = z0 - (front ? OVER : 0), ez1 = z1 + (back ? OVER : 0);
    // deck top and underside
    m.quadN([ex0, TOP, ez0], [ex0, TOP, ez1], [ex1, TOP, ez1], [ex1, TOP, ez0], deckHex, 0, 1, 0);
    m.quadN([ex0, TOP - TH, ez0], [ex1, TOP - TH, ez0], [ex1, TOP - TH, ez1], [ex0, TOP - TH, ez1], sideHex, 0, -1, 0);
    // open sides get a fascia, so the deck reads as a solid span
    if (left) m.quadN([ex0, TOP - TH, ez0], [ex0, TOP - TH, ez1], [ex0, TOP, ez1], [ex0, TOP, ez0], sideHex, -1, 0, 0);
    if (right) m.quadN([ex1, TOP - TH, ez0], [ex1, TOP, ez0], [ex1, TOP, ez1], [ex1, TOP - TH, ez1], sideHex, 1, 0, 0);
    if (front) m.quadN([ex0, TOP - TH, ez0], [ex0, TOP, ez0], [ex1, TOP, ez0], [ex1, TOP - TH, ez0], sideHex, 0, 0, -1);
    if (back) m.quadN([ex0, TOP - TH, ez1], [ex1, TOP - TH, ez1], [ex1, TOP, ez1], [ex0, TOP, ez1], sideHex, 0, 0, 1);
    // A side along the stroke is a rail. An open end along the stroke is a
    // landing on the bank. At a bend the open edge is railed, so the span
    // stays closed all the way round.
    const otherAxis = (dx, dz) => {
      const q = at.get((c.gx + dx) + ',' + (c.gz + dz));
      return !!q && q.axis !== c.axis;
    };
    // A bend can turn on the next cell or on the diagonal, so both are read.
    const bend = otherAxis(1, 0) || otherAxis(-1, 0) || otherAxis(0, 1) || otherAxis(0, -1)
      || otherAxis(1, 1) || otherAxis(1, -1) || otherAxis(-1, 1) || otherAxis(-1, -1);
    const side = (edge, alongX, dir) => {
      const end = alongX ? (c.axis === 0) : (c.axis === 1);
      if (end && !bend) {
        // bank end: a landing slab and a stone abutment under it
        if (alongX) {
          landing(edge + dir * 0.11, z, 0.22, 0.25 + 0.10);
          post(edge, z - 0.175, 0.42, 0.09);
          post(edge, z + 0.175, 0.42, 0.09);
        } else {
          landing(x, edge + dir * 0.11, 0.25 + 0.10, 0.22);
          post(x - 0.175, edge, 0.42, 0.09);
          post(x + 0.175, edge, 0.42, 0.09);
        }
        return;
      }
      if (alongX) {
        rail(edge + dir * RAIL_T / 2, z, RAIL_T, CELL);
        post(edge, z - CELL / 2, 0.36, POST);
        post(edge, z + CELL / 2, 0.36, POST);
      } else {
        rail(x, edge + dir * RAIL_T / 2, CELL, RAIL_T);
        post(x - CELL / 2, edge, 0.36, POST);
        post(x + CELL / 2, edge, 0.36, POST);
      }
    };
    if (left) side(ex0, true, -1);
    if (right) side(ex1, true, 1);
    if (front) side(ez0, false, -1);
    if (back) side(ez1, false, 1);
    // a pier under the water, every two units along the span
    if (c.surf === SURF.WATER && (c.axis === 0 ? c.gx : c.gz) % 8 === 0) {
      m.box(x, (TOP - TH) / 2, z, 0.18, TOP - TH, 0.18, pierHex);
    }
  }
}

// ---- fences ---------------------------------------------------------------
// Fence cells are squares on the ground, each with a global grid id (gx, gz)
// and the axis the run was drawn along (0 runs along X, 1 runs along Z).
// fenceLayout turns a set of fence cells into posts (one at every cell) and
// panels between the cells of one run. A panel joins one cell of the run to
// the next, so it faces along the drawn line, and each panel ends on the post
// of the cell before and after it. Cells of the other axis that touch the end
// of a run (a corner or a T join) are joined too, so corners close up.
// Returns { posts: [{gx, gz}], panels: [[a, b]] } with a lower than b.
export function fenceLayout(cells) {
  const at = new Map();
  const k = (gx, gz) => gx + ',' + gz;
  for (const c of cells) at.set(k(c.gx, c.gz), c);
  const get = (gx, gz) => at.get(k(gx, gz));
  // True when no fence cell sits between two cells on the line from centre to
  // centre. A run drawn in steps of up to 0.35 units can skip one cell.
  const clear = (p, q) => {
    const sx = q.gx - p.gx, sz = q.gz - p.gz;
    if (Math.abs(sx) <= 1 && Math.abs(sz) <= 1) return true;
    for (const t of [0.25, 0.5, 0.75]) {
      const gx = Math.floor(p.gx + 0.5 + sx * t), gz = Math.floor(p.gz + 0.5 + sz * t);
      if ((gx === p.gx && gz === p.gz) || (gx === q.gx && gz === q.gz)) continue;
      if (at.has(k(gx, gz))) return false;
    }
    return true;
  };
  const panels = new Map();
  const link = (p, q) => {
    const a = (p.gx < q.gx || (p.gx === q.gx && p.gz < q.gz)) ? p : q;
    const b = a === p ? q : p;
    panels.set(k(a.gx, a.gz) + '|' + k(b.gx, b.gz), [a, b]);
  };
  // nearest cell of the same run on one side of p: a step of one or two cells
  // along the run, drifting at most as far across as it steps along
  const along = (p, side) => {
    let best = null, score = 1e9;
    for (const d of [1, 2]) {
      for (let e = -d; e <= d; e++) {
        const q = p.axis === 0 ? get(p.gx + side * d, p.gz + e) : get(p.gx + e, p.gz + side * d);
        if (!q || q.axis !== p.axis || !clear(p, q)) continue;
        const sc = d * 10 + Math.abs(e);
        if (sc < score) { best = q; score = sc; }
      }
    }
    return best;
  };
  // nearest cell of the other axis, for a corner set on the diagonal
  const perpCache = new Map();
  const perp = (p) => {
    if (perpCache.has(p)) return perpCache.get(p);
    let best = null, score = 1e9;
    for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
      if (!dx && !dz) continue;
      const q = get(p.gx + dx, p.gz + dz);
      if (!q || q.axis === p.axis) continue;
      const sc = dx * dx + dz * dz;
      if (sc < score) { best = q; score = sc; }
    }
    perpCache.set(p, best);
    return best;
  };
  const ACROSS = [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]];
  for (const p of cells) {
    const l = along(p, -1), r = along(p, 1);
    if (l) link(p, l);
    if (r) link(p, r);
    // corner: a cell of the other axis straight ahead, one or two cells off
    for (const [dx, dz] of ACROSS) {
      const q = get(p.gx + dx, p.gz + dz);
      if (!q || q.axis === p.axis || !clear(p, q)) continue;
      link(p, q);
    }
    // corner set on the diagonal: join when both pick each other
    const q = perp(p);
    if (q && perp(q) === p) link(p, q);
  }
  const posts = cells.map((c) => ({ gx: c.gx, gz: c.gz }));
  posts.sort((a, b) => a.gx - b.gx || a.gz - b.gz);
  const panelList = Array.from(panels.values());
  panelList.sort((A, B) => A[0].gx - B[0].gx || A[0].gz - B[0].gz || A[1].gx - B[1].gx || A[1].gz - B[1].gz);
  return { posts, panels: panelList };
}

// One fence post, standing on the ground at (x, z).
export function addFencePost(m, x, z, style) {
  const wood = style.wood;
  m.origin(x, 0, z, 0);
  if (style.clay) m.rbox(0, 0.31, 0, 0.09, 0.62, 0.09, wood, 0.03);
  else m.box(0, 0.31, 0, 0.06, 0.62, 0.06, wood);
  m.origin(0, 0, 0, 0);
}

// One fence panel: two rails from post to post, facing along the line from
// (x1, z1) to (x2, z2). Its ends land on the centres of the two posts, so
// panels meet end to end and do not pass each other.
export function addFencePanel(m, x1, z1, x2, z2, style) {
  const dx = x2 - x1, dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  if (len < 1e-4) return;
  const wood = style.wood;
  m.origin((x1 + x2) / 2, 0, (z1 + z2) / 2, Math.atan2(dz, dx));
  if (style.clay) {
    m.rbox(0, 0.46, 0, len, 0.1, 0.07, wood, 0.03);
    m.rbox(0, 0.26, 0, len, 0.1, 0.07, wood, 0.03);
  } else {
    m.box(0, 0.46, 0, len, 0.05, 0.02, wood);
    m.box(0, 0.26, 0, len, 0.05, 0.02, wood);
  }
  m.origin(0, 0, 0, 0);
}
