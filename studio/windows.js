// Hand-edited building windows: shape, count, size, push, erase and add.
// One flat panel with a frame per window, drawn into the same tile mesh as the
// house. Nothing here adds a light, a material or a draw call.
//
// A window is a small plain object:
//   { wall: 'front'|'bayFront'|..., u, y, shape, size, push }
// u is along the wall, y is up from the ground, push moves it out (+) or in (-).
// The data lives on the building item as item.win and is saved only for edited
// buildings, so old maps and untouched houses keep their exact old drawing.

import { shade, ERA_BY_ID, chicagoWallSurf } from './art.js';

export const WIN_SHAPES = ['square', 'tall', 'wide', 'arch'];
const SHAPE_SIZE = {
  square: [0.34, 0.36],
  tall: [0.24, 0.44],
  wide: [0.48, 0.28],
  arch: [0.30, 0.46],
};
export const WIN_BORDER = 0.035;
export const WIN_BASE_OFF = 0.10;
export const WIN_PUSH_STEP = 0.035;
export const WIN_PUSH_MIN = -0.06;
export const WIN_PUSH_MAX = 0.28;
export const WIN_SIZE_STEP = 0.12;
export const WIN_SIZE_MIN = 0.65;
export const WIN_SIZE_MAX = 1.5;

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

// Same formula as buildingSize() in shapes.js. Kept here so window picking and
// drawing do not depend on the drawing module.
export function buildingMetrics(era, style, floors) {
  const q = style.blocky ? (v) => Math.max(style.blocky, Math.round(v / style.blocky) * style.blocky) : (v) => v;
  const w = q(4.0 * era.w * style.width);
  const d = q(3.2 * era.d * style.width);
  const fh = q(era.floorH * style.floorH);
  return { w, d, fh, h: fh * Math.max(1, floors || 1), floors: Math.max(1, floors || 1) };
}

// Geometry shared with chicago.js for the front bay and the entry side.
export function houseLayout(item, era, w, d, fh, H) {
  const zf = d / 2;
  const baySide = item.form === 'l' ? -1 : 1;
  const out = { zf, baySide, hasBay: false, bay: null, door: null };
  const ht = era.houseType;
  if (ht === 'bungalow') {
    out.hasBay = true;
    out.bay = { xBay: baySide * (-w * 0.17), bw: w * 0.56, bz: zf + 0.15, depth: 0.34 };
    out.door = { x: -baySide * (w * 0.28), half: 0.28, top: 0.24 + Math.min(0.78, H - 0.46) };
  } else if (ht === 'twflat') {
    out.hasBay = true;
    out.bay = { xBay: baySide * w * 0.2, bw: w * 0.5, bz: zf + 0.16, depth: 0.36 };
    out.door = { x: -baySide * w * 0.28, half: 0.30, top: fh + 0.95 };
  } else if (ht === 'greystone') {
    out.hasBay = true;
    out.bay = { xBay: -baySide * w * 0.16, bw: w * 0.52, bz: zf + 0.14, depth: 0.32 };
    out.door = { x: baySide * w * 0.3, half: 0.52, top: 0.36 + Math.min(0.78, fh - 0.42) };
  }
  if (out.bay) {
    const b = out.bay;
    b.x0 = b.xBay - b.bw / 2;
    b.x1 = b.xBay + b.bw / 2;
    b.zFace = b.bz + b.depth / 2;
    b.z0 = b.bz - b.depth / 2;
    b.z1 = b.bz + b.depth / 2;
    b.z = b.bz;
  }
  return out;
}

export function windowWalls(item, era, w, d, fh, H) {
  const zf = d / 2;
  const yMin = 0.22;
  const yMax = Math.max(yMin + 0.3, H - 0.10);
  const walls = {};
  const add = (id, axis, plane, dir, uMin, uMax, front) => {
    walls[id] = { id, axis, plane, dir, uMin, uMax, yMin, yMax, front: !!front };
  };
  add('front', 'x', zf, 1, -w / 2, w / 2, true);
  add('back', 'x', -zf, -1, -w / 2, w / 2, false);
  add('left', 'z', -w / 2, -1, -d / 2, d / 2, false);
  add('right', 'z', w / 2, 1, -d / 2, d / 2, false);
  const lay = houseLayout(item, era, w, d, fh, H);
  if (lay.bay) {
    const b = lay.bay;
    add('bayFront', 'x', b.zFace, 1, b.x0, b.x1, true);
    add('bayLeft', 'z', b.x0, -1, b.z0, b.z1, false);
    add('bayRight', 'z', b.x1, 1, b.z0, b.z1, false);
  }
  return walls;
}

export function innerDims(win) {
  const base = SHAPE_SIZE[win.shape] || SHAPE_SIZE.square;
  const s = clamp(Number(win.size) || 1, WIN_SIZE_MIN, WIN_SIZE_MAX);
  return { w: base[0] * s, h: base[1] * s };
}

export function outerDims(win) {
  const d = innerDims(win);
  return { w: d.w + WIN_BORDER * 2, h: d.h + WIN_BORDER * 2 };
}

// u and y are stored as fractions of the wall (0..1 along the wall, 0..1
// from just above ground to just below the roof line). That is what makes a
// window follow its wall when the art style changes the building proportions.
function toFraction(wall, u, y) {
  return {
    u: (u - wall.uMin) / (wall.uMax - wall.uMin),
    y: (y - wall.yMin) / (wall.yMax - wall.yMin),
  };
}

export function windowLocal(win, wall) {
  return {
    u: wall.uMin + win.u * (wall.uMax - wall.uMin),
    y: wall.yMin + win.y * (wall.yMax - wall.yMin),
  };
}

export function windowFits(win, walls) {
  const wall = walls[win.wall];
  if (!wall) return false;
  const o = outerDims(win);
  const p = windowLocal(win, wall);
  if (p.u - o.w / 2 < wall.uMin - 1e-6 || p.u + o.w / 2 > wall.uMax + 1e-6) return false;
  if (p.y - o.h / 2 < wall.yMin - 1e-6 || p.y + o.h / 2 > wall.yMax + 1e-6) return false;
  return true;
}

function normWin(w) {
  const shape = WIN_SHAPES.includes(w.shape) ? w.shape : 'square';
  return {
    wall: String(w.wall || 'front'),
    u: Number.isFinite(+w.u) ? +w.u : 0.5,
    y: Number.isFinite(+w.y) ? +w.y : 0.5,
    shape,
    size: clamp(Number.isFinite(+w.size) ? +w.size : 1, WIN_SIZE_MIN, WIN_SIZE_MAX),
    push: clamp(Number.isFinite(+w.push) ? +w.push : 0, WIN_PUSH_MIN, WIN_PUSH_MAX),
  };
}

// A house's built-in windows, used the first time a building is edited.
// The three Beverly house types keep their original window positions.
export function defaultWindows(item, era, style) {
  const { w, d, fh, h: H, floors } = buildingMetrics(era, style, item.floors);
  const walls = windowWalls(item, era, w, d, fh, H);
  const lay = houseLayout(item, era, w, d, fh, H);
  const list = [];
  const add = (wallId, u, y, shape = 'square', size = 1) => {
    const wall = walls[wallId];
    if (!wall) return;
    const f = toFraction(wall, u, y);
    const win = normWin({ wall: wallId, u: f.u, y: f.y, shape, size, push: 0 });
    if (windowFits(win, walls)) list.push(win);
  };
  const ht = era.houseType;
  if (ht === 'bungalow') {
    const b = lay.bay, wy = 0.24 + (H - 0.24) * 0.58;
    for (let i = 0; i < 3; i++) add('bayFront', b.xBay + (i - 1) * b.bw * 0.29, wy, 'square', 1.0);
    add('bayLeft', b.z, wy, 'tall', 0.9);
    add('bayRight', b.z, wy, 'tall', 0.9);
    const sy = H * 0.55;
    add('left', -d * 0.18, sy, 'square', 1.0);
    add('right', -d * 0.18, sy, 'square', 1.0);
    return list;
  }
  if (ht === 'twflat') {
    const b = lay.bay;
    for (let f = 0; f < Math.min(2, floors); f++) {
      const wy = f * fh + fh * 0.55;
      for (let i = 0; i < 2; i++) add('bayFront', b.xBay + (i - 0.5) * b.bw * 0.46, wy, 'square', 1.15);
      add('bayLeft', b.z, wy, 'tall', 0.9);
      add('bayRight', b.z, wy, 'tall', 0.9);
      add('front', -lay.baySide * w * 0.14, wy, 'square', 1.0);
    }
    for (const wid of ['left', 'right']) for (let f = 0; f < Math.min(2, floors); f++) add(wid, -d * 0.12, f * fh + fh * 0.55, 'square', 1.0);
    return list;
  }
  if (ht === 'greystone') {
    const b = lay.bay;
    for (let f = 0; f < Math.min(2, floors); f++) {
      const wy = f * fh + fh * 0.55;
      for (let i = 0; i < 2; i++) add('bayFront', b.xBay + (i - 0.5) * b.bw * 0.48, wy, 'square', 1.1);
      add('bayLeft', b.z, wy, 'tall', 0.9);
      add('bayRight', b.z, wy, 'tall', 0.9);
      add('front', lay.baySide * w * 0.12, wy, 'square', 1.0);
    }
    if (floors >= 2) add('front', lay.door.x, fh + fh * 0.55, 'square', 1.0);
    for (const wid of ['left', 'right']) for (let f = 0; f < Math.min(2, floors); f++) add(wid, -d * 0.1, f * fh + fh * 0.55, 'square', 1.0);
    return list;
  }
  if (ht) {
    // Other Beverly houses: a clean front grid, one row per floor, plus sides.
    const nf = Math.min(floors, 3);
    for (let f = 0; f < nf; f++) {
      const wy = floors === 1 ? H * 0.56 : f * fh + fh * 0.55;
      add('front', -w * 0.24, wy, 'square', 1.1);
      add('front', w * 0.24, wy, 'square', 1.1);
      add('left', -d * 0.12, wy, 'square', 1.0);
      add('right', -d * 0.12, wy, 'square', 1.0);
    }
    return list;
  }
  // The nine build eras with their upper-floor window row.
  const cols = Math.max(1, Math.min(3, Math.round(w / 1.25)));
  const gap = w / (cols + 1);
  for (let f = 1; f < floors; f++) {
    const wy = f * fh + fh * 0.42;
    for (let c = 0; c < cols; c++) add('front', -w / 2 + gap * (c + 1), wy, 'square', 1.1);
  }
  return list;
}

export function normalizeWindows(list) {
  return Array.isArray(list) ? list.map(normWin) : [];
}

// Local point on a wall at offset `off` outward from the wall surface.
function wallPoint(wall, u, y, off) {
  const d = wall.plane + wall.dir * off;
  return wall.axis === 'x' ? [u, y, d] : [d, y, u];
}

function wallNormal(wall) {
  return wall.axis === 'x' ? [0, 0, wall.dir] : [wall.dir, 0, 0];
}

function faceQuad(m, wall, u0, y0, u1, y1, off, hex) {
  const a = wallPoint(wall, u0, y0, off);
  const b = wallPoint(wall, u1, y0, off);
  const c = wallPoint(wall, u1, y1, off);
  const d = wallPoint(wall, u0, y1, off);
  const n = wallNormal(wall);
  m.quadN(a, b, c, d, hex, n[0], n[1], n[2]);
}

function faceTri(m, wall, p1, p2, p3, off, hex) {
  const a = wallPoint(wall, p1[0], p1[1], off);
  const b = wallPoint(wall, p2[0], p2[1], off);
  const c = wallPoint(wall, p3[0], p3[1], off);
  const n = wallNormal(wall);
  m.triN(a, b, c, hex, n[0], n[1], n[2]);
}

function drawRectWindow(m, wall, u, y, gw, gh, off, trim, glass, glassSurf = 0) {
  const B = WIN_BORDER;
  const hw = gw / 2, hh = gh / 2;
  // frame: top, bottom, left, right strips
  faceQuad(m, wall, u - hw - B, y + hh, u + hw + B, y + hh + B, off, trim);
  faceQuad(m, wall, u - hw - B, y - hh - B, u + hw + B, y - hh, off, trim);
  if (glassSurf === 7 && !m.baked) {
    // Realistic: two short stepped bands under the sill read as contact shade
    faceQuad(m, wall, u - hw - B, y - hh - B - 0.03, u + hw + B, y - hh - B, off, shade(trim, -0.55));
    faceQuad(m, wall, u - hw - B, y - hh - B - 0.09, u + hw + B, y - hh - B - 0.03, off, shade(trim, -0.25));
  }
  faceQuad(m, wall, u - hw - B, y - hh, u - hw, y + hh, off, trim);
  faceQuad(m, wall, u + hw, y - hh, u + hw + B, y + hh, off, trim);
  // recessed glass panel, slightly closer to the wall
  const prev = m.realSurf;
  m.realSurf = glassSurf;
  faceQuad(m, wall, u - hw, y - hh, u + hw, y + hh, off - 0.015, glass);
  m.realSurf = prev;
}

function drawArchWindow(m, wall, u, y, gw, gh, off, trim, glass, glassSurf = 0) {
  const B = WIN_BORDER;
  const r = gw / 2;
  const bottom = y - gh / 2;
  const spring = y + gh / 2 - r;
  const ro = r + B;
  // side and bottom frame strips
  faceQuad(m, wall, u - ro, bottom - B, u + ro, bottom, off, trim);
  if (glassSurf === 7 && !m.baked) {
    faceQuad(m, wall, u - ro, bottom - B - 0.03, u + ro, bottom - B, off, shade(trim, -0.55));
    faceQuad(m, wall, u - ro, bottom - B - 0.09, u + ro, bottom - B - 0.03, off, shade(trim, -0.25));
  }
  faceQuad(m, wall, u - ro, bottom, u - r, spring, off, trim);
  faceQuad(m, wall, u + r, bottom, u + ro, spring, off, trim);
  // curved frame band around the top
  const seg = 6;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI, a1 = ((i + 1) / seg) * Math.PI;
    const o0 = [u + Math.cos(a0) * ro, spring + Math.sin(a0) * ro];
    const o1 = [u + Math.cos(a1) * ro, spring + Math.sin(a1) * ro];
    const i0 = [u + Math.cos(a0) * r, spring + Math.sin(a0) * r];
    const i1 = [u + Math.cos(a1) * r, spring + Math.sin(a1) * r];
    const a = wallPoint(wall, o0[0], o0[1], off), b = wallPoint(wall, o1[0], o1[1], off);
    const c = wallPoint(wall, i1[0], i1[1], off), d = wallPoint(wall, i0[0], i0[1], off);
    const n = wallNormal(wall);
    m.quadN(a, b, c, d, trim, n[0], n[1], n[2]);
  }
  // recessed glass: lower rectangle and a semicircular top
  const prev = m.realSurf;
  m.realSurf = glassSurf;
  faceQuad(m, wall, u - r, bottom, u + r, spring, off - 0.015, glass);
  const ctr = [u, spring];
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI, a1 = ((i + 1) / seg) * Math.PI;
    faceTri(m, wall, ctr, [u + Math.cos(a0) * r, spring + Math.sin(a0) * r], [u + Math.cos(a1) * r, spring + Math.sin(a1) * r], off - 0.015, glass);
  }
  m.realSurf = prev;
}

export function drawEditedWindows(m, item, era, style, w, d, fh, H) {
  if (!Array.isArray(item.win)) return;
  const walls = windowWalls(item, era, w, d, fh, H);
  const neon = !!style.neon;
  // Realistic: dark trim on greystone, light trim on brick, and glass tagged
  // 7 so the Realistic shader adds the diagonal shine.
  const stone = style.realistic && chicagoWallSurf(era) === 2;
  const trimBase = neon ? shade(era.trim, -0.82) : (stone ? '#3b3f3e' : era.trim);
  const glassBase = neon ? '#ffe6b0' : era.window;
  const glassSurf = style.realistic ? 7 : 0;
  for (let i = 0; i < item.win.length; i++) {
    const win = item.win[i];
    if (!win || !windowFits(win, walls)) continue;
    const wall = walls[win.wall];
    const dims = innerDims(win);
    const off = WIN_BASE_OFF + (win.push || 0);
    const picked = item._winSel === i;
    const trim = picked ? '#ffd08a' : trimBase;
    const p = windowLocal(win, wall);
    if (win.shape === 'arch') drawArchWindow(m, wall, p.u, p.y, dims.w, dims.h, off, trim, glassBase, glassSurf);
    else drawRectWindow(m, wall, p.u, p.y, dims.w, dims.h, off, trim, glassBase, glassSurf);
  }
}

// World center of one window, used by taps and the test hook.
export function windowWorldCenter(item, win, walls) {
  const wall = walls[win.wall];
  if (!wall) return null;
  const off = WIN_BASE_OFF + (win.push || 0);
  const wp = windowLocal(win, wall);
  const p = wallPoint(wall, wp.u, wp.y, off);
  const rot = item.rot || 0, c = Math.cos(rot), s = Math.sin(rot);
  return [item.x + p[0] * c - p[2] * s, 0.02 + p[1], item.z + p[0] * s + p[2] * c];
}

// Ray from the camera through the glass of one window. Returns null if no wall
// is hit. `hit.index` is the window under the ray, or -1.
export function pickWindowAt(item, era, style, ray, walls, list) {
  const { w, d, fh, H } = buildingMetrics(era, style, item.floors);
  walls = walls || windowWalls(item, era, w, d, fh, H);
  list = list || normalizeWindows(item.win);
  // Bring the world ray into the building's local frame (the house and its
  // windows are drawn rotated by item.rot).
  const rot = item.rot || 0, c = Math.cos(rot), s = Math.sin(rot);
  const rx = ray.x0 - item.x, ry = ray.y0 - 0.02, rz = ray.z0 - item.z;
  const ox = rx * c + rz * s, oy = ry, oz = -rx * s + rz * c;
  const dx = ray.dx * c + ray.dz * s, dy = ray.dy, dz = -ray.dx * s + ray.dz * c;
  let best = null;
  for (const id of Object.keys(walls)) {
    const wall = walls[id];
    let t;
    if (wall.axis === 'x') {
      if (Math.abs(dz) < 1e-6) continue;
      t = (wall.plane - oz) / dz;
      if (t <= 0 || wall.dir * dz >= -1e-4) continue;
    } else {
      if (Math.abs(dx) < 1e-6) continue;
      t = (wall.plane - ox) / dx;
      if (t <= 0 || wall.dir * dx >= -1e-4) continue;
    }
    const u = wall.axis === 'x' ? ox + dx * t : oz + dz * t;
    const y = oy + dy * t;
    if (u < wall.uMin || u > wall.uMax || y < wall.yMin || y > wall.yMax) continue;
    if (!best || t < best.t) best = { wallId: id, u, y, t, index: -1 };
  }
  if (!best) return null;
  let bestHit = -1, bestDist = Infinity;
  const hitWall = walls[best.wallId];
  for (let i = 0; i < list.length; i++) {
    const win = list[i];
    if (win.wall !== best.wallId || !windowFits(win, walls)) continue;
    const o = outerDims(win);
    const p = windowLocal(win, hitWall);
    if (Math.abs(best.u - p.u) <= o.w / 2 + 0.015 && Math.abs(best.y - p.y) <= o.h / 2 + 0.015) {
      const dist = Math.hypot(best.u - p.u, best.y - p.y);
      if (dist < bestDist) { bestDist = dist; bestHit = i; }
    }
  }
  best.index = bestHit;
  return best;
}

// Bounding-box pick for the building under the finger. Buildings do not rotate,
// so one axis-aligned box around the walls, bay, porch and roof is enough.
export function pickBuilding(ray, world, style) {
  let best = null;
  for (const tile of world.tiles.values()) {
    for (const it of tile.items) {
      if (it.kind !== 'build') continue;
      const era = ERA_BY_ID[it.era] || ERA_BY_ID.modern;
      // style may be a style object or a function that gives one piece's look
      const st = typeof style === 'function' ? style(it, tile) : style;
      const { w, d, fh, h } = buildingMetrics(era, st, it.floors);
      // Tight around the real body plus a little roof and bay, so a tap through
      // a gap does not grab the padded corner of the next house in the row.
      const padX = w / 2 + 0.2, padZ = d / 2 + 0.45, top = h + 1.0;
      const ro = it.rot || 0, cc = Math.cos(ro), ss = Math.sin(ro);
      const rx0 = ray.x0 - it.x, rz0 = ray.z0 - it.z;
      const lx0 = rx0 * cc + rz0 * ss, lz0 = -rx0 * ss + rz0 * cc;
      const ldx = ray.dx * cc + ray.dz * ss, ldz = -ray.dx * ss + ray.dz * cc;
      let tmin = 0, tmax = Infinity;
      const slab = (p, dir, lo, hi) => {
        if (Math.abs(dir) < 1e-9) return p >= lo && p <= hi;
        let a = (lo - p) / dir, b = (hi - p) / dir;
        if (a > b) { const t = a; a = b; b = t; }
        tmin = Math.max(tmin, a);
        tmax = Math.min(tmax, b);
        return tmin <= tmax;
      };
      if (!slab(lx0, ldx, -padX, padX)) continue;
      if (!slab(ray.y0, ray.dy, 0, top)) continue;
      if (!slab(lz0, ldz, -padZ, padZ)) continue;
      // A camera inside a padded box (a nearby tall building or porch) must
      // not grab every tap: only buildings the ray enters from outside count.
      if (tmin <= 1e-6) continue;
      const t = tmin;
      if (!best || t < best.t) best = { item: it, tile, t };
    }
  }
  return best;
}

// Best free spot on one wall for a Count More tap. Returns the new window or
// null when the wall is full or the new window would fall outside it.
export function findWindowSlot(list, wallId, walls, era, layout, baseWin) {
  const wall = walls[wallId];
  if (!wall) return null;
  const probe = normWin({ ...baseWin, wall: wallId, push: 0 });
  const o = outerDims(probe);
  const uLo = wall.uMin + o.w / 2 + 0.02;
  const uHi = wall.uMax - o.w / 2 - 0.02;
  if (uLo > uHi) return null;
  const y = wall.yMin + probe.y * (wall.yMax - wall.yMin);
  if (y - o.h / 2 < wall.yMin || y + o.h / 2 > wall.yMax) return null;
  const existing = [];
  for (const w of list) {
    if (w.wall !== wallId) continue;
    const p = windowLocal(w, wall);
    existing.push({ w, p, o: outerDims(w) });
  }
  let best = null, bestScore = -1e9;
  for (let k = 0; k <= 16; k++) {
    const u = uLo + (uHi - uLo) * k / 16;
    if (wallId === 'front' && layout) {
      if (layout.bay && u > layout.bay.x0 - o.w / 2 - 0.06 && u < layout.bay.x1 + o.w / 2 + 0.06) continue;
      if (layout.door && y - o.h / 2 < layout.door.top && Math.abs(u - layout.door.x) < layout.door.half + o.w / 2) continue;
    }
    let ok = true, minD = 1e9;
    for (const e of existing) {
      const need = (o.w + e.o.w) / 2 + 0.04;
      const vy = Math.abs(y - e.p.y) < (o.h + e.o.h) / 2 + 0.02;
      if (vy && Math.abs(u - e.p.u) < need) { ok = false; break; }
      minD = Math.min(minD, Math.abs(u - e.p.u));
    }
    if (!ok) continue;
    const edge = Math.min(u - uLo, uHi - u);
    const score = edge + Math.min(minD, 2) * 0.15;
    if (score > bestScore) { bestScore = score; best = u; }
  }
  if (best === null) return null;
  const win = normWin({ ...probe, u: (best - wall.uMin) / (wall.uMax - wall.uMin) });
  return windowFits(win, walls) ? win : null;
}

// Build a window for an Add tap. Returns null if it would fall outside the
// wall or sit on top of another window.
export function makeWindowAt(wallId, u, y, list, walls) {
  const wall = walls[wallId];
  if (!wall) return null;
  if (u < wall.uMin || u > wall.uMax || y < wall.yMin || y > wall.yMax) return null;
  const f = toFraction(wall, u, y);
  const win = normWin({ wall: wallId, u: f.u, y: f.y, shape: 'square', size: 1, push: 0 });
  if (!windowFits(win, walls)) return null;
  const o = outerDims(win);
  const p = windowLocal(win, wall);
  for (const e of list) {
    if (e.wall !== wallId) continue;
    const eo = outerDims(e);
    const ep = windowLocal(e, wall);
    if (Math.abs(ep.u - p.u) < (o.w + eo.w) / 2 + 0.03 && Math.abs(ep.y - p.y) < (o.h + eo.h) / 2 + 0.03) return null;
  }
  return win;
}

// Compact save form: [wall, u, y, shape, size, push].
export function packWindows(list) {
  return normalizeWindows(list).map((w) => [w.wall, +w.u.toFixed(4), +w.y.toFixed(4), w.shape, +w.size.toFixed(3), +w.push.toFixed(3)]);
}

export function unpackWindows(raw) {
  if (!Array.isArray(raw)) return undefined;
  return raw.map((d) => Array.isArray(d)
    ? normWin({ wall: d[0], u: d[1], y: d[2], shape: d[3], size: d[4], push: d[5] })
    : normWin(d));
}
