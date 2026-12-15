// Baked light for Glade Studio.
//
// One 256 x 256 light picture per tile. It is made ONCE on the phone (or any
// device), saved with the map as a small compressed image, and then only read
// by the ground shader as one texture lookup. No real lights are added and no
// extra drawing pass runs per frame.
//
// Channels of the picture (all opaque, so the PNG keeps every value exact):
//   R = shadow      (0 none .. 255 full)
//   G = warm light  (0 none .. 255 strong)  from lamps and porch lights
//   B = 0
//   A = 255
//
// The studio scale is 1 unit = 2 m. One picture pixel covers one ground cell
// (0.25 units = 0.5 m), so a whole tile (64 units = 128 m) fits in 256 x 256.
import { ERA_BY_ID } from './art.js';
import { buildingSize } from './shapes.js';
import { N, WORLD, CELL, HALF } from './world.js';

export const BAKE_SIZE = 256;
export const BAKE_VERSION = 1;

// Sun direction from the studio's own sun light: the sun sits at
// (-12, 24, +10) from the view target, so a shadow moves east (+x) and north
// (-z) on the ground by this much for every unit of height.
export const SUN = { x: 12 / 24, z: -10 / 24 };

// How far a light picture reaches for objects outside the tile (world units).
const REACH = 8;
// Soft edge of the shadows in world units (one pixel = 0.25 units).
const SHADOW_SOFT = 0.9;

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (t) => { t = clamp01(t); return t * t * (3 - 2 * t); };

// Height added by the roof above the top floor, per roof shape.
function roofRise(era) {
  const t = era.roofType;
  if (t === 'flat' || t === 'decoCrown' || t === 'cyberTop' || t === 'falseFront') return 0.35;
  if (t === 'pediment') return 0.75;
  if (t === 'curvedHip' || t === 'deepHip') return 0.95;
  if (t === 'curvedHipLow') return 0.6;
  return 1.25; // steep gable
}

// ---- convex polygon helpers (x, z) ----------------------------------------
function rotRect(x, z, rot, hw, hd) {
  const c = Math.cos(rot), s = Math.sin(rot);
  const pts = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
  return pts.map(([lx, lz]) => [x + lx * c + lz * s, z - lx * s + lz * c]);
}

function convexHull(points) {
  const pts = points.slice().sort((a, b) => (a[0] - b[0]) || (a[1] - b[1]));
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop(); upper.pop();
  return lower.concat(upper);
}

function ensureCCW(poly) {
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  return area < 0 ? poly.slice().reverse() : poly;
}

// Signed distance to a convex polygon: positive inside, negative outside.
function signedDist(poly, px, pz) {
  let min = 1e9;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const ex = b[0] - a[0], ez = b[1] - a[1];
    const len = Math.hypot(ex, ez) || 1e-6;
    const d = (ex * (pz - a[1]) - ez * (px - a[0])) / len;
    if (d < min) min = d;
  }
  return min;
}

// ---- bake sources ----------------------------------------------------------
// Everything near one tile that can throw shadow or warm light, taken from the
// tiles already in memory (no new tiles are made for a bake).
export function bakeSources(world, tile, tiles) {
  const list = tiles || [...world.tiles.values()];
  const x0 = tile.ox - HALF, z0 = tile.oz - HALF;
  const x1 = x0 + WORLD, z1 = z0 + WORLD;
  const out = { builds: [], walls: [], lamps: [] };
  const near = (x, z, reach) => x > x0 - reach && x < x1 + reach && z > z0 - reach && z < z1 + reach;
  for (const t of list) {
    for (const it of t.items) {
      if (it.kind === 'build') {
        if (!near(it.x, it.z, REACH)) continue;
        const era = ERA_BY_ID[it.era] || ERA_BY_ID.modern;
        const size = buildingSize(era, { width: 1, floorH: 1 }, it.floors || 1);
        out.builds.push({
          x: it.x, z: it.z, rot: it.rot || 0,
          w: size.w, d: size.d, h: size.h + roofRise(era),
          doorW: Math.min(0.95, size.w * 0.3),
        });
      } else if (it.kind === 'lamp') {
        if (near(it.x, it.z, 4)) out.lamps.push({ x: it.x, z: it.z });
      }
    }
    for (const [key, w] of t.walls) {
      const cx = key % N, cz = Math.floor(key / N);
      const x = t.ox + (cx + 0.5) * CELL - HALF;
      const z = t.oz + (cz + 0.5) * CELL - HALF;
      if (!near(x, z, 4)) continue;
      out.walls.push({ x, z, axis: w.axis, kind: w.kind });
    }
  }
  return out;
}

// ---- raster helpers --------------------------------------------------------
function shadowPoly(poly, strength, soft, SH, x0, z0) {
  poly = ensureCCW(poly);
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  for (const p of poly) {
    if (p[0] < minX) minX = p[0];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] < minZ) minZ = p[1];
    if (p[1] > maxZ) maxZ = p[1];
  }
  const step = WORLD / BAKE_SIZE;
  const jx0 = Math.max(0, Math.floor((minX - soft - x0) / step));
  const jx1 = Math.min(BAKE_SIZE - 1, Math.ceil((maxX + soft - x0) / step));
  const iz0 = Math.max(0, Math.floor((minZ - soft - z0) / step));
  const iz1 = Math.min(BAKE_SIZE - 1, Math.ceil((maxZ + soft - z0) / step));
  if (jx0 > jx1 || iz0 > iz1) return;
  const n = poly.length;
  for (let iz = iz0; iz <= iz1; iz++) {
    const wz = z0 + (iz + 0.5) * step;
    const row = iz * BAKE_SIZE;
    for (let jx = jx0; jx <= jx1; jx++) {
      const wx = x0 + (jx + 0.5) * step;
      let sd = 1e9;
      for (let i = 0; i < n; i++) {
        const a = poly[i], b = poly[(i + 1) % n];
        const ex = b[0] - a[0], ez = b[1] - a[1];
        const d = (ex * (wz - a[1]) - ez * (wx - a[0])) / (Math.hypot(ex, ez) || 1e-6);
        if (d < sd) sd = d;
      }
      if (sd <= -soft) continue;
      const cov = sd >= 0 ? 1 : smooth((sd + soft) / soft);
      const v = cov * strength;
      const k = row + jx;
      if (v > SH[k]) SH[k] = v;
    }
  }
}

// Soft dark band hugging a footprint: the shade under the eaves of a house.
function aoPoly(poly, strength, width, SH, x0, z0) {
  poly = ensureCCW(poly);
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  for (const p of poly) {
    if (p[0] < minX) minX = p[0];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] < minZ) minZ = p[1];
    if (p[1] > maxZ) maxZ = p[1];
  }
  const step = WORLD / BAKE_SIZE;
  const jx0 = Math.max(0, Math.floor((minX - width - x0) / step));
  const jx1 = Math.min(BAKE_SIZE - 1, Math.ceil((maxX + width - x0) / step));
  const iz0 = Math.max(0, Math.floor((minZ - width - z0) / step));
  const iz1 = Math.min(BAKE_SIZE - 1, Math.ceil((maxZ + width - z0) / step));
  if (jx0 > jx1 || iz0 > iz1) return;
  const n = poly.length;
  for (let iz = iz0; iz <= iz1; iz++) {
    const wz = z0 + (iz + 0.5) * step;
    const row = iz * BAKE_SIZE;
    for (let jx = jx0; jx <= jx1; jx++) {
      const wx = x0 + (jx + 0.5) * step;
      let sd = 1e9;
      for (let i = 0; i < n; i++) {
        const a = poly[i], b = poly[(i + 1) % n];
        const ex = b[0] - a[0], ez = b[1] - a[1];
        const d = (ex * (wz - a[1]) - ez * (wx - a[0])) / (Math.hypot(ex, ez) || 1e-6);
        if (d < sd) sd = d;
      }
      const outside = sd >= 0 ? 0 : -sd;
      if (outside >= width) continue;
      const cov = 1 - smooth(outside / width);
      const v = cov * strength;
      const k = row + jx;
      if (v > SH[k]) SH[k] = v;
    }
  }
}

function warmPool(cx, cz, radius, strength, WM, x0, z0) {
  const step = WORLD / BAKE_SIZE;
  const jx0 = Math.max(0, Math.floor((cx - radius - x0) / step));
  const jx1 = Math.min(BAKE_SIZE - 1, Math.ceil((cx + radius - x0) / step));
  const iz0 = Math.max(0, Math.floor((cz - radius - z0) / step));
  const iz1 = Math.min(BAKE_SIZE - 1, Math.ceil((cz + radius - z0) / step));
  if (jx0 > jx1 || iz0 > iz1) return;
  const r2 = radius * radius;
  for (let iz = iz0; iz <= iz1; iz++) {
    const dz = z0 + (iz + 0.5) * step - cz;
    const row = iz * BAKE_SIZE;
    for (let jx = jx0; jx <= jx1; jx++) {
      const dx = x0 + (jx + 0.5) * step - cx;
      const q = (dx * dx + dz * dz) / r2;
      if (q >= 1) continue;
      const f = (1 - q) * (1 - q) * strength;
      const k = row + jx;
      WM[k] += f;
    }
  }
}

// ---- bake one tile ---------------------------------------------------------
// Returns a 256 x 256 x 4 array (R shadow, G warm, B 0, A 255).
export function bakeTilePixels(tile, src) {
  const S = BAKE_SIZE;
  const SH = new Float32Array(S * S);
  const WM = new Float32Array(S * S);
  const x0 = tile.ox - HALF, z0 = tile.oz - HALF;
  const margin = 2.5; // sources this close to the tile can reach into it
  const inRange = (x, z) => x > x0 - margin && x < x0 + WORLD + margin && z > z0 - margin && z < z0 + WORLD + margin;

  // Houses: shadow (hull of the footprint and the footprint shifted by the sun
  // over the full height), a soft band under the eaves, a soft patch under the
  // porch or awning in front of the door, and a warm porch light at the door.
  for (const b of src.builds) {
    if (!inRange(b.x, b.z)) continue;
    const foot = rotRect(b.x, b.z, b.rot, b.w / 2, b.d / 2);
    const shifted = foot.map(([px, pz]) => [px + SUN.x * b.h, pz + SUN.z * b.h]);
    shadowPoly(convexHull(foot.concat(shifted)), 0.84, SHADOW_SOFT, SH, x0, z0);
    aoPoly(foot, 0.5, 1.05, SH, x0, z0);
    const cs = Math.cos(b.rot), sn = Math.sin(b.rot);
    // under a porch/awning: a soft dark patch in front of the door side (+z local)
    const pc = b.d / 2 + 0.55;
    const porch = rotRect(b.x + pc * sn, b.z + pc * cs, b.rot, Math.min(b.w * 0.5, 1.7), 0.62);
    shadowPoly(porch, 0.42, 0.55, SH, x0, z0);
    // warm porch light at the door
    const dl = b.d / 2 + 0.3;
    warmPool(b.x + dl * sn, b.z + dl * cs, 2.0, 0.6, WM, x0, z0);
  }

  // Walls and fences: a strip shadow from each cell, offset by the sun.
  for (const w of src.walls) {
    if (!inRange(w.x, w.z)) continue;
    const h = w.kind === 'wall' ? 1.0 : 0.62;
    const hx = w.axis === 0 ? 0.14 : 0.17;
    const hz = w.axis === 0 ? 0.17 : 0.14;
    const foot = rotRect(w.x, w.z, 0, hx, hz);
    const shifted = foot.map(([px, pz]) => [px + SUN.x * h, pz + SUN.z * h]);
    shadowPoly(convexHull(foot.concat(shifted)), w.kind === 'wall' ? 0.6 : 0.45, 0.45, SH, x0, z0);
  }

  // Lamps: a warm pool on the ground around each post.
  for (const l of src.lamps) {
    if (!inRange(l.x, l.z)) continue;
    warmPool(l.x, l.z, 2.8, 0.92, WM, x0, z0);
  }

  const out = new Uint8Array(S * S * 4);
  for (let i = 0, k = 0; i < S * S; i++, k += 4) {
    out[k] = Math.round(clamp01(SH[i]) * 255);
    out[k + 1] = Math.round(clamp01(WM[i]) * 255);
    out[k + 2] = 0;
    out[k + 3] = 255;
  }
  return out;
}

// ---- save as a small compressed image -------------------------------------
let encCanvas = null;
export function encodeBake(pixels) {
  if (!encCanvas) { encCanvas = document.createElement('canvas'); encCanvas.width = BAKE_SIZE; encCanvas.height = BAKE_SIZE; }
  const ctx = encCanvas.getContext('2d');
  const img = new ImageData(new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.byteLength), BAKE_SIZE, BAKE_SIZE);
  ctx.putImageData(img, 0, 0);
  // lossless PNG keeps the shadow and warm channels exact
  return encCanvas.toDataURL('image/png');
}

export function decodeBake(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const cv = document.createElement('canvas');
        cv.width = BAKE_SIZE; cv.height = BAKE_SIZE;
        const ctx = cv.getContext('2d');
        ctx.drawImage(img, 0, 0, BAKE_SIZE, BAKE_SIZE);
        const d = ctx.getImageData(0, 0, BAKE_SIZE, BAKE_SIZE).data;
        const out = new Uint8Array(BAKE_SIZE * BAKE_SIZE * 4);
        out.set(d);
        resolve(out);
      } catch (e) { reject(e); }
    };
    img.onerror = () => reject(new Error('could not read baked light'));
    img.src = url;
  });
}
