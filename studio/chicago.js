// Chicago neighbourhood geometry for the Beverly map: brick bungalows, two-flats
// with stacked back porches, greystones, cottages, ridge houses (gable, hip and
// tower), a corner store with a sign, a church with a bell tower, a school block,
// plus parked cars, a small train platform and its track.
//
// Everything is added into the same merged tile Mesh as the rest of the studio
// (one draw call per tile) and uses only the existing save fields. It is called
// from addBuilding() when an era has a houseType, and from the tile builder for
// the car / platform / track prop kinds.

import { shade, chicagoWallSurf } from './art.js';
import { drawEditedWindows } from './windows.js';

const LIT = ['#ffe6b0', '#cfe8ff', '#ffd08a'];
const CAR_COLORS = {
  red: '#7e322b', blue: '#35536f', grey: '#7d8284', green: '#3f5c49',
  white: '#d8d5cc', black: '#2c2f31', tan: '#a48c6c',
};

function addChicagoHouseBody(m, item, era, style, w, d, fh, H, r, seed) {
  const edited = Array.isArray(item.win);
  const clay = !!style.clay;
  const lite = !!style.lowpoly;
  const neon = !!style.neon;
  const anime = !!style.anime;
  const cartoon = !!style.cartoon;
  const realistic = !!style.realistic;
  const lego = !!style.lego;
  const wallSurf = realistic ? chicagoWallSurf(era) : 0;

  const wall = neon ? shade(era.wall, -0.94) : era.wall;
  const wallAlt = neon ? shade(era.wall2, -0.94) : era.wall2;
  const trim = neon ? shade(era.trim, -0.82) : era.trim;
  let roofA = neon ? shade(era.roof, -0.93) : era.roof;
  let roofB = neon ? shade(era.roof2, -0.93) : era.roof2;
  const winTrim = wallSurf === 2 ? '#3b3f3e' : trim;
  const winSash = wallSurf === 2 ? '#5a5e5c' : shade(trim, -0.32);
  if (lego) {
    // each roof gets its own bright plastic colour instead of one grey for all
    const roofs = ['#e63b2e', '#2f8fe8', '#34c44a', '#f2c21a', '#ff8a1f', '#35c5d6'];
    const ri = Math.abs(Math.floor(seed || 1)) % roofs.length;
    roofA = roofs[ri];
    roofB = roofs[(ri + 2) % roofs.length];
  }
  const doorC = neon ? shade(era.door, -0.7) : era.door;
  const stone = neon ? wallAlt : (era.stone || '#8f8c82');
  const stoneDark = neon ? wallAlt : shade(era.stone || '#8f8c82', -0.12);

  const glassHex = (i) => {
    if (neon) return r() > 0.38 ? LIT[Math.floor(r() * LIT.length)] : shade(era.window, -0.75);
    const g = ['#26323a', '#2d3b44', '#222d34', '#33434b'];
    return g[Math.floor(Math.abs((seed || 1) + (i || 0) * 5)) % g.length];
  };

  // Style shapes: Anime trims are thin and delicate, Cartoon trims are heavy
  // and chunky, and Lego parts are thick blocks with no razor edges.
  const B = (x, y, z, sx, sy, sz, hex) => {
    if (anime) {
      const mn = Math.min(sx, sy, sz);
      if (mn < 0.14) {
        if (sx === mn) sx = Math.max(0.022, sx * 0.62);
        else if (sy === mn) sy = Math.max(0.022, sy * 0.62);
        else sz = Math.max(0.022, sz * 0.62);
      }
    } else if (cartoon) {
      const mn = Math.min(sx, sy, sz);
      if (mn < 0.16) {
        const grow = 1.45;
        if (sx === mn) sx *= grow;
        else if (sy === mn) sy *= grow;
        else sz *= grow;
      }
    } else if (lego) {
      const mn = Math.min(sx, sy, sz);
      if (mn < 0.10) {
        if (sx === mn) sx = 0.10;
        else if (sy === mn) sy = 0.10;
        else sz = 0.10;
      }
    }
    const prevSurf = m.realSurf;
    if (realistic && (hex === wall || hex === wallAlt)) m.realSurf = wallSurf;
    if (clay && Math.min(sx, sy, sz) > 0.1) m.rbox(x, y, z, sx, sy, sz, hex, Math.min(0.09, Math.min(sx, sy, sz) * 0.24));
    else m.box(x, y, z, sx, sy, sz, hex);
    m.realSurf = prevSurf;
  };

  // Realistic contact shading: a short soft gradient on the wall under a
  // window sill, canopy, stoop or eave. Two vertex colours, no extra light.
  const contactFront = (x, yTop, z, w, h, hexBottom, hexTop, surf) => {
    if (!realistic || m.baked) return;
    const prev = m.realSurf;
    m.realSurf = surf;
    m.quad([x - w / 2, yTop - h, z], [x + w / 2, yTop - h, z], [x + w / 2, yTop, z], [x - w / 2, yTop, z], hexBottom, undefined, hexTop);
    m.realSurf = prev;
  };
  const contactSide = (sx, xw, yTop, z, w, h, hexBottom, hexTop, surf) => {
    if (!realistic || m.baked) return;
    const prev = m.realSurf;
    m.realSurf = surf;
    const x = xw + sx * 0.006;
    if (sx > 0) m.quad([x, yTop - h, z + w / 2], [x, yTop - h, z - w / 2], [x, yTop, z - w / 2], [x, yTop, z + w / 2], hexBottom, undefined, hexTop);
    else m.quad([x, yTop - h, z - w / 2], [x, yTop - h, z + w / 2], [x, yTop, z + w / 2], [x, yTop, z - w / 2], hexBottom, undefined, hexTop);
    m.realSurf = prev;
  };
  // Realistic window trim: one merged frame (16 tris) instead of four boxes
  // (48 tris). Only the front and outer side faces are drawn.
  const frameFront = (x, y, zf, ww, wh, t, depth, hex) => {
    const x0 = x - ww / 2 - t, x1 = x + ww / 2 + t;
    const y0 = y - wh / 2 - t, y1 = y + wh / 2 + t;
    const ix0 = x - ww / 2, ix1 = x + ww / 2;
    const iy0 = y - wh / 2, iy1 = y + wh / 2;
    const z = zf + depth;
    m.quadN([x0, iy1, z], [x1, iy1, z], [x1, y1, z], [x0, y1, z], hex, 0, 0, 1);
    m.quadN([x0, y0, z], [x1, y0, z], [x1, iy0, z], [x0, iy0, z], hex, 0, 0, 1);
    m.quadN([x0, iy0, z], [ix0, iy0, z], [ix0, iy1, z], [x0, iy1, z], hex, 0, 0, 1);
    m.quadN([ix1, iy0, z], [x1, iy0, z], [x1, iy1, z], [ix1, iy1, z], hex, 0, 0, 1);
    m.quadN([x0, y1, z], [x1, y1, z], [x1, y1, zf], [x0, y1, zf], hex, 0, 1, 0);
    m.quadN([x0, y0, zf], [x1, y0, zf], [x1, y0, z], [x0, y0, z], hex, 0, -1, 0);
    m.quadN([x0, y0, zf], [x0, y0, z], [x0, y1, z], [x0, y1, zf], hex, -1, 0, 0);
    m.quadN([x1, y0, z], [x1, y0, zf], [x1, y1, zf], [x1, y1, z], hex, 1, 0, 0);
  };
  const frameSide = (sx, xw, y, z, ww, wh, t, depth, hex) => {
    const z0 = z - ww / 2 - t, z1 = z + ww / 2 + t;
    const y0 = y - wh / 2 - t, y1 = y + wh / 2 + t;
    const iz0 = z - ww / 2, iz1 = z + ww / 2;
    const iy0 = y - wh / 2, iy1 = y + wh / 2;
    const xf = xw + sx * depth, xb = xw;
    const nx = sx;
    m.quadN([xf, iy1, z0], [xf, iy1, z1], [xf, y1, z1], [xf, y1, z0], hex, nx, 0, 0);
    m.quadN([xf, y0, z0], [xf, y0, z1], [xf, iy0, z1], [xf, iy0, z0], hex, nx, 0, 0);
    m.quadN([xf, iy0, z0], [xf, iy0, iz0], [xf, iy1, iz0], [xf, iy1, z0], hex, nx, 0, 0);
    m.quadN([xf, iy0, iz1], [xf, iy0, z1], [xf, iy1, z1], [xf, iy1, iz1], hex, nx, 0, 0);
    m.quadN([xb, y1, z0], [xf, y1, z0], [xf, y1, z1], [xb, y1, z1], hex, 0, 1, 0);
    m.quadN([xb, y0, z0], [xf, y0, z0], [xf, y0, z1], [xb, y0, z1], hex, 0, -1, 0);
    m.quadN([xb, y0, z0], [xf, y0, z0], [xf, y1, z0], [xb, y1, z0], hex, 0, 0, -1);
    m.quadN([xb, y0, z1], [xf, y0, z1], [xf, y1, z1], [xb, y1, z1], hex, 0, 0, 1);
  };

  // A window on a wall that faces +z (front) at local z = zf.
  const fWin = (x, y, zf, ww, wh, hex) => {
    if (edited) return;
    if (clay) {
      m.cpanel(x, y, zf, ww, wh, hex, 1, shade(wall, -0.35));
      B(x, y - wh / 2 - 0.045, zf + 0.05, ww + 0.14, 0.06, 0.12, trim);
      return;
    }
    if (lite) { B(x, y, zf + 0.02, ww, wh, 0.06, hex); return; }
    if (lego) {
      // chunky toy window: thick white frame and one flat glass block
      m.box(x, y, zf + 0.015, ww + 0.14, wh + 0.14, 0.055, '#f7f7f2');
      m.box(x, y, zf + 0.048, ww, wh, 0.055, hex);
      m.box(x, y - wh / 2 - 0.09, zf + 0.06, ww + 0.25, 0.09, 0.14, '#aab2bb');
      return;
    }
    if (anime) {
      // delicate shape: tall narrow pane, thin frame and one fine mullion
      const w2 = ww * 0.80, h2 = wh * 1.20;
      m.box(x, y, zf + 0.012, w2 + 0.07, h2 + 0.07, 0.035, trim);
      m.box(x, y, zf + 0.036, w2, h2, 0.04, hex);
      m.box(x, y, zf + 0.064, 0.018, h2, 0.018, shade(trim, -0.30));
      m.box(x, y - h2 / 2 - 0.045, zf + 0.046, w2 + 0.13, 0.032, 0.08, trim);
      m.box(x, y + h2 / 2 + 0.042, zf + 0.036, w2 + 0.10, 0.028, 0.065, trim);
      return;
    }
    if (cartoon) {
      // oversized simple window, deep bold frame, no small cross bars
      const w2 = ww * 1.12, h2 = wh * 1.08;
      m.box(x, y, zf + 0.015, w2 + 0.24, h2 + 0.24, 0.07, trim);
      m.box(x, y, zf + 0.054, w2, h2, 0.075, hex);
      m.box(x, y - h2 / 2 - 0.15, zf + 0.066, w2 + 0.40, 0.15, 0.17, trim);
      m.box(x, y + h2 / 2 + 0.15, zf + 0.06, w2 + 0.34, 0.13, 0.14, trim);
      return;
    }
    if (realistic) {
      // one merged trim frame: 4 front quads + 4 outer side quads = 16 tris,
      // instead of four boxes (48 tris). Back and inner faces are skipped.
      const t = 0.055;
      m.winFrames++;
      const prevFrameSurf = m.realSurf;
      m.realSurf = 0;
      frameFront(x, y, zf, ww, wh, t, 0.085, winTrim);
      m.realSurf = prevFrameSurf;
      const prevSurf = m.realSurf;
      m.realSurf = 7;
      m.box(x, y, zf + 0.038, ww, wh, 0.05, hex);
      m.realSurf = prevSurf;
      m.box(x, y, zf + 0.067, 0.028, wh, 0.016, winSash);
      m.box(x, y + wh * 0.08, zf + 0.067, ww, 0.028, 0.016, winSash);
      m.box(x, y + wh / 2 + 0.10, zf + 0.055, ww + 0.28, 0.085, 0.15, trim);
      m.box(x, y + wh / 2 + 0.155, zf + 0.05, ww * 0.20, 0.065, 0.11, shade(trim, 0.10));
      m.box(x, y - wh / 2 - 0.105, zf + 0.068, ww + 0.32, 0.075, 0.20, trim);
      m.box(x, y - wh / 2 - 0.165, zf + 0.055, ww + 0.18, 0.045, 0.10, shade(trim, -0.22));
      contactFront(x, y - wh / 2 - 0.1875, zf + 0.006, ww + 0.32, 0.10, wall, shade(wall, -0.42), wallSurf);
      return;
    }
    B(x, y, zf + 0.015, ww + 0.11, wh + 0.11, 0.055, trim);
    B(x, y, zf + 0.045, ww, wh, 0.06, hex);
    if (ww > 0.3) {
      B(x, y, zf + 0.08, 0.028, wh, 0.025, shade(trim, -0.35));
      B(x, y + wh * 0.12, zf + 0.08, ww, 0.026, 0.025, shade(trim, -0.35));
    }
    B(x, y - wh / 2 - 0.06, zf + 0.05, ww + 0.17, 0.07, 0.15, trim);
    B(x, y + wh / 2 + 0.06, zf + 0.045, ww + 0.17, 0.06, 0.13, trim);
  };

  // A window on a side wall at local x = ±w/2, facing out along sx (±1).
  const sWin = (sx, xw, y, z, ww, wh, hex) => {
    if (edited) return;
    if (clay) {
      B(xw + sx * 0.035, y, z, 0.12, wh + 0.12, ww + 0.12, trim);
      B(xw + sx * 0.075, y, z, 0.12, wh, ww, hex);
      return;
    }
    if (lite) return;
    if (lego) {
      m.box(xw + sx * 0.015, y, z, 0.05, wh + 0.14, ww + 0.14, '#f7f7f2');
      m.box(xw + sx * 0.05, y, z, 0.05, wh, ww, hex);
      return;
    }
    if (anime) {
      const w2 = ww * 0.84, h2 = wh * 1.18;
      m.box(xw + sx * 0.012, y, z, 0.032, h2 + 0.06, w2 + 0.06, trim);
      m.box(xw + sx * 0.036, y, z, 0.036, h2, w2, hex);
      return;
    }
    if (cartoon) {
      const w2 = ww * 1.12, h2 = wh * 1.10;
      m.box(xw + sx * 0.02, y, z, 0.06, h2 + 0.20, w2 + 0.20, trim);
      m.box(xw + sx * 0.055, y, z, 0.065, h2, w2, hex);
      return;
    }
    if (realistic) {
      const t = 0.055;
      m.winFrames++;
      const prevFrameSurf = m.realSurf;
      m.realSurf = 0;
      frameSide(sx, xw, y, z, ww, wh, t, 0.085, winTrim);
      m.realSurf = prevFrameSurf;
      const prevSurf = m.realSurf;
      m.realSurf = 7;
      m.box(xw + sx * 0.042, y, z, 0.05, wh, ww, hex);
      m.realSurf = prevSurf;
      m.box(xw + sx * 0.07, y + wh * 0.08, z, 0.016, 0.028, ww, winSash);
      m.box(xw + sx * 0.055, y + wh / 2 + 0.085, z, 0.14, 0.075, ww + 0.24, trim);
      m.box(xw + sx * 0.065, y - wh / 2 - 0.09, z, 0.18, 0.065, ww + 0.28, trim);
      contactSide(sx, xw, y - wh / 2 - 0.1225, z, ww + 0.28, 0.10, wall, shade(wall, -0.42), wallSurf);
      return;
    }
    B(xw + sx * 0.02, y, z, 0.055, wh + 0.1, ww + 0.1, trim);
    B(xw + sx * 0.05, y, z, 0.06, wh, ww, hex);
  };

  const door = (x, yBase, zf, dw, dh, hex, facade) => {
    if (clay) { m.cpanel(x, yBase + dh / 2, zf, dw, dh, hex, 1, shade(wall, -0.35)); return; }
    if (lego) {
      m.box(x, yBase + (dh + 0.08) / 2, zf + 0.012, dw + 0.14, dh + 0.08, 0.055, '#f7f7f2');
      m.box(x, yBase + dh / 2, zf + 0.048, dw, dh, 0.055, hex);
      m.box(x + dw * 0.28, yBase + dh * 0.48, zf + 0.09, 0.09, 0.09, 0.05, '#f2c21a');
      return;
    }
    if (anime) {
      const dw2 = dw * 0.84, dh2 = dh * 1.07;
      m.box(x, yBase + dh2 / 2, zf + 0.01, dw2 + 0.075, dh2 + 0.06, 0.04, trim);
      m.box(x, yBase + dh2 / 2, zf + 0.036, dw2, dh2, 0.042, hex);
      m.box(x + dw2 * 0.30, yBase + dh2 * 0.48, zf + 0.07, 0.028, 0.028, 0.02, trim);
      return;
    }
    if (cartoon) {
      const dw2 = dw * 1.18, dh2 = dh * 1.10;
      m.box(x, yBase + dh2 / 2, zf + 0.015, dw2 + 0.22, dh2 + 0.12, 0.065, trim);
      m.box(x, yBase + dh2 / 2, zf + 0.054, dw2, dh2, 0.068, hex);
      m.box(x + dw2 * 0.30, yBase + dh2 * 0.46, zf + 0.10, 0.085, 0.085, 0.05, trim);
      return;
    }
    if (realistic) {
      // The facade door is a little smaller and has no top cap, so the photo's
      // transom above it stays visible.
      const fw = facade ? 0.08 : 0.18;
      const fh2 = facade ? 0.02 : 0.12;
      m.box(x, yBase + dh / 2, zf + 0.012, dw + fw, dh + fh2, 0.05, trim);
      m.box(x, yBase + dh / 2, zf + 0.04, dw, dh, 0.05, hex);
      m.box(x, yBase + dh * 0.30, zf + 0.073, dw * 0.68, dh * 0.32, 0.016, shade(hex, -0.18));
      m.box(x, yBase + dh * 0.70, zf + 0.073, dw * 0.68, dh * 0.32, 0.016, shade(hex, -0.18));
      m.box(x, yBase + dh * 0.90, zf + 0.073, dw * 0.86, dh * 0.10, 0.018, shade(hex, 0.28));
      if (!facade) m.box(x, yBase + dh + 0.105, zf + 0.055, dw + 0.30, 0.085, 0.15, trim);
      m.box(x + dw * 0.30, yBase + dh * 0.48, zf + 0.09, 0.038, 0.09, 0.04, '#b08d45');
      return;
    }
    B(x, yBase + dh / 2, zf + 0.02, dw + 0.13, dh + 0.08, 0.06, trim);
    B(x, yBase + dh / 2, zf + 0.05, dw, dh, 0.06, hex);
    if (!lite) B(x + dw * 0.28, yBase + dh * 0.48, zf + 0.085, 0.045, 0.06, 0.025, trim);
  };

  const doorBack = (x, yBase, zf, dw, dh, hex) => {
    if (clay) { m.cpanel(x, yBase + dh / 2, zf, dw, dh, hex, -1, shade(wall, -0.35)); return; }
    B(x, yBase + dh / 2, zf - 0.02, dw + 0.11, dh + 0.08, 0.06, trim);
    B(x, yBase + dh / 2, zf - 0.05, dw, dh, 0.06, hex);
  };

  // Solid steps that stack down and out along +z from a wall at zWall.
  const steps = (x, zWall, yBase, count, width, hex) => {
    for (let i = 0; i < count; i++) {
      const top = yBase * (count - i) / (count + 0.4);
      if (top > 0.02) {
        if (cartoon) B(x, top / 2, zWall + 0.14 + i * 0.24, width * 1.14, top * 1.08, 0.27, hex);
        else if (anime) B(x, top / 2, zWall + 0.13 + i * 0.20, width * 0.86, top, 0.21, hex);
        else B(x, top / 2, zWall + 0.14 + i * 0.22, width, top, 0.24, hex);
      }
    }
  };

  const chimney = (x, z, y0, y1) => {
    if (anime) {
      B(x, (y0 + y1) / 2, z, 0.25, y1 - y0, 0.25, stone);
      B(x, y1 + 0.035, z, 0.33, 0.06, 0.33, trim);
      B(x, y1 + 0.10, z, 0.16, 0.10, 0.16, shade(stone, -0.12));
    } else if (cartoon) {
      B(x, (y0 + y1) / 2, z, 0.50, y1 - y0, 0.50, stone);
      B(x, y1 + 0.07, z, 0.68, 0.15, 0.68, trim);
    } else if (lego) {
      B(x, (y0 + y1) / 2, z, 0.44, y1 - y0, 0.44, stone);
      B(x, y1 + 0.055, z, 0.58, 0.12, 0.58, '#aab2bb');
    } else if (realistic) {
      B(x, (y0 + y1) / 2, z, 0.38, y1 - y0, 0.38, stone);
      B(x, y1 + 0.035, z, 0.48, 0.08, 0.48, shade(stone, -0.12));
      B(x, y1 + 0.105, z, 0.56, 0.075, 0.56, trim);
      for (const s of [-1, 1]) B(x + s * 0.14, y1 + 0.20, z, 0.12, 0.16, 0.12, '#a86448');
    } else {
      B(x, (y0 + y1) / 2, z, 0.34, y1 - y0, 0.34, stone);
      B(x, y1 + 0.04, z, 0.44, 0.1, 0.44, trim);
    }
  };

  // Low hipped roof: four slopes, a short ridge, a fascia board. Clay gets two
  // soft stacked slabs; low-poly gets four flat faces with no trim.
  const hipRoof = (cx, cz, rw, rd, y, rise, over, colA, colB, ridgeFrac) => {
    if (clay) {
      B(cx, y + rise * 0.3, cz, rw + over * 2, rise * 0.58, rd + over * 2, colA);
      B(cx, y + rise * 0.72, cz, rw * 0.72 + over, rise * 0.5, rd * 0.68 + over, colB);
      return;
    }
    // Anime: small delicate eaves and a taller roof. Cartoon: a big heavy
    // overhang and a low chunky roof. Realistic: classical eaves with gutter.
    const ov = anime ? over * 0.60 : cartoon ? over * 1.55 : realistic ? over * 1.12 : over;
    const rr = anime ? rise * 1.14 : cartoon ? rise * 0.84 : realistic ? rise * 1.08 : rise;
    const hw = rw / 2 + ov, hd = rd / 2 + ov;
    const rh = Math.max(0.08, hw * ridgeFrac);
    const prevSurf = m.realSurf;
    m.realSurf = 3;
    m.quadN([cx - hw, y, cz + hd], [cx + hw, y, cz + hd], [cx + rh, y + rr, cz], [cx - rh, y + rr, cz], colA, 0, 1, 1);
    m.quadN([cx + hw, y, cz - hd], [cx - hw, y, cz - hd], [cx - rh, y + rr, cz], [cx + rh, y + rr, cz], colA, 0, 1, -1);
    m.triN([cx + hw, y, cz + hd], [cx + hw, y, cz - hd], [cx + rh, y + rr, cz], colB, 1, 1, 0);
    m.triN([cx - hw, y, cz - hd], [cx - hw, y, cz + hd], [cx - rh, y + rr, cz], colB, -1, 1, 0);
    m.realSurf = prevSurf;
    if (!lite) {
      const fhT = cartoon ? 0.17 : anime ? 0.035 : realistic ? 0.085 : 0.08;
      B(cx, y - 0.04, cz + hd, hw * 2, fhT, 0.1, trim);
      B(cx, y - 0.04, cz - hd, hw * 2, fhT, 0.1, trim);
      B(cx + hw, y - 0.04, cz, 0.1, fhT, hd * 2, trim);
      B(cx - hw, y - 0.04, cz, 0.1, fhT, hd * 2, trim);
      if (anime) for (const s of [-1, 1]) B(cx + s * (rh + 0.06), y + rr + 0.10, cz, 0.055, 0.16, 0.08, trim);
      if (realistic) {
        const gc = '#3f4445';
        B(cx, y - fhT * 0.5 - 0.02, cz + hd + 0.06, hw * 2 + 0.05, 0.065, 0.09, gc);
        B(cx, y - fhT * 0.5 - 0.02, cz - hd - 0.06, hw * 2 + 0.05, 0.065, 0.09, gc);
        B(cx + hw + 0.06, y - fhT * 0.5 - 0.02, cz, 0.09, 0.065, hd * 2 + 0.05, gc);
        B(cx - hw - 0.06, y - fhT * 0.5 - 0.02, cz, 0.09, 0.065, hd * 2 + 0.05, gc);
      }
    }
    B(cx, y + rr + 0.04, cz, rh * 2 + (cartoon ? 0.32 : anime ? 0.12 : 0.18), cartoon ? 0.16 : anime ? 0.06 : 0.1, cartoon ? 0.24 : anime ? 0.11 : 0.16, colB);
    if (realistic) {
      const tiles = Math.max(2, Math.round((rh * 2) / 0.36));
      for (let i = 0; i <= tiles; i++) B(cx - rh + (i / tiles) * rh * 2, y + rr + 0.12, cz, 0.17, 0.045, 0.19, shade(colB, 0.12));
    }
  };

  // Gable roof. ridgeZ true: the ridge runs front to back, so the gable triangle
  // faces the street (front gable). False: the ridge runs left to right.
  const gable = (cx, cz, rw, rd, y, rise, over, colA, colB, ridgeZ, gableHex) => {
    if (clay) {
      B(cx, y + rise * 0.28, cz, rw + over * 2, rise * 0.52, rd + over * 2, colA);
      if (ridgeZ) B(cx, y + rise * 0.7, cz, rw * 0.56 + 0.24, rise * 0.46, rd + over * 2 + 0.18, colB);
      else B(cx, y + rise * 0.7, cz, rw + over * 2 + 0.18, rise * 0.46, rd * 0.56 + 0.24, colB);
      return;
    }
    const ov = anime ? over * 0.60 : cartoon ? over * 1.55 : realistic ? over * 1.12 : over;
    const rr = anime ? rise * 1.18 : cartoon ? rise * 0.80 : realistic ? rise * 1.10 : rise;
    const hw = rw / 2 + ov, hd = rd / 2 + ov;
    const fhT = cartoon ? 0.17 : anime ? 0.035 : realistic ? 0.085 : 0.08;
    const prevSurf = m.realSurf;
    if (ridgeZ) {
      m.realSurf = 3;
      m.quadN([cx - hw, y, cz + hd], [cx - hw, y, cz - hd], [cx, y + rr, cz - hd], [cx, y + rr, cz + hd], colA, -1, 1, 0);
      m.quadN([cx + hw, y, cz - hd], [cx + hw, y, cz + hd], [cx, y + rr, cz + hd], [cx, y + rr, cz - hd], colB, 1, 1, 0);
      m.realSurf = (gableHex === wall || gableHex === wallAlt) ? wallSurf : 0;
      m.triN([cx - rw / 2, y, cz + rd / 2], [cx + rw / 2, y, cz + rd / 2], [cx, y + rr, cz + rd / 2], gableHex, 0, 0, 1);
      m.triN([cx + rw / 2, y, cz - rd / 2], [cx - rw / 2, y, cz - rd / 2], [cx, y + rr, cz - rd / 2], gableHex, 0, 0, -1);
      m.realSurf = prevSurf;
      if (!lite) {
        B(cx, y + rr + 0.04, cz, cartoon ? 0.26 : anime ? 0.07 : 0.15, cartoon ? 0.15 : anime ? 0.055 : 0.1, rd + ov * 2, colB);
        B(cx, y - 0.04, cz + hd, hw * 2, fhT, 0.1, trim);
        B(cx, y - 0.04, cz - hd, hw * 2, fhT, 0.1, trim);
        if (cartoon) B(cx, y + rr * 0.30, cz + rd / 2 + 0.04, 0.18, rr * 0.62, 0.13, trim);
        if (anime) B(cx, y + rr + 0.12, cz, 0.05, 0.17, 0.07, trim);
        if (realistic) {
          const gc = '#3f4445';
          B(cx, y - fhT * 0.5 - 0.02, cz + hd + 0.06, hw * 2 + 0.05, 0.065, 0.09, gc);
          B(cx, y - fhT * 0.5 - 0.02, cz - hd - 0.06, hw * 2 + 0.05, 0.065, 0.09, gc);
          const tiles = Math.max(2, Math.round((rd + ov * 2) / 0.38));
          for (let i = 0; i <= tiles; i++) B(cx, y + rr + 0.12, cz - rd / 2 - ov + (i / tiles) * (rd + ov * 2), 0.19, 0.045, 0.18, shade(colB, 0.12));
        }
      }
    } else {
      m.realSurf = 3;
      m.quadN([cx - hw, y, cz + hd], [cx + hw, y, cz + hd], [cx + hw, y + rr, cz], [cx - hw, y + rr, cz], colA, 0, 1, 1);
      m.quadN([cx + hw, y, cz - hd], [cx - hw, y, cz - hd], [cx - hw, y + rr, cz], [cx + hw, y + rr, cz], colB, 0, 1, -1);
      m.realSurf = (gableHex === wall || gableHex === wallAlt) ? wallSurf : 0;
      m.triN([cx + rw / 2, y, cz - rd / 2], [cx + rw / 2, y, cz + rd / 2], [cx + rw / 2, y + rr, cz], gableHex, 1, 0, 0);
      m.triN([cx - rw / 2, y, cz + rd / 2], [cx - rw / 2, y, cz - rd / 2], [cx - rw / 2, y + rr, cz], gableHex, -1, 0, 0);
      m.realSurf = prevSurf;
      if (!lite) {
        B(cx, y + rr + 0.04, cz, rw + ov * 2, cartoon ? 0.15 : anime ? 0.055 : 0.1, cartoon ? 0.24 : anime ? 0.07 : 0.15, colB);
        B(cx + hw, y - 0.04, cz, 0.1, fhT, hd * 2, trim);
        B(cx - hw, y - 0.04, cz, 0.1, fhT, hd * 2, trim);
        if (anime) for (const s of [-1, 1]) B(cx + s * (hw - 0.05), y + rr + 0.10, cz, 0.055, 0.15, 0.07, trim);
        if (realistic) {
          const gc = '#3f4445';
          B(cx + hw + 0.06, y - fhT * 0.5 - 0.02, cz, 0.09, 0.065, hd * 2 + 0.05, gc);
          B(cx - hw - 0.06, y - fhT * 0.5 - 0.02, cz, 0.09, 0.065, hd * 2 + 0.05, gc);
          const tiles = Math.max(2, Math.round((rw + ov * 2) / 0.36));
          for (let i = 0; i <= tiles; i++) B(cx - rw / 2 - ov + (i / tiles) * (rw + ov * 2), y + rr + 0.12, cz, 0.18, 0.045, 0.19, shade(colB, 0.12));
        }
      }
    }
  };

  const zf = d / 2;
  const baySide = item.form === 'l' ? -1 : 1;
  const floors = item.floors || 2;

  // ---- brick bungalow: low and wide, raised basement, low hipped roof with
  // wide overhangs, front dormer, porch with steps, wide front bay next to the
  // door, limestone trim
  if (era.houseType === 'bungalow') {
    // red brick bungalow: the main front wall carries the house-front photo;
    // the projecting bay is still real geometry beside the photo door.
    const useFacade = realistic && era.id === 'chi_bungalow';
    const bw = useFacade ? w * 0.46 : w * 0.56;
    const xBay = useFacade ? baySide * w * 0.25 : baySide * w * 0.17;
    const xDoor = useFacade ? -0.008 : -baySide * (w * 0.28);
    if (useFacade) {
      const prev = m.realSurf;
      // front face = 5 (photo facade), other faces = 8 (brick tile at the
      // smaller scale that matches the photo's brick courses)
      m.realSurf = 8;
      m.box(0, H / 2, 0, w, H, d, wall, 0, 5);
      m.realSurf = prev;
    } else {
      B(0, H / 2, 0, w, H, d, wall);
    }
    // raised limestone basement and trim
    B(0, 0.17, 0, w + 0.09, 0.34, d + 0.09, trim);
    B(0, 0.36, 0, w + 0.05, 0.06, d + 0.05, shade(trim, -0.12));
    if (!lite) B(0, H - 0.04, 0, w + 0.06, 0.08, d + 0.06, trim);

    // wide front bay beside the door
    const bz = zf + 0.17;
    const wy = 0.34 + (H - 0.34) * 0.56;
    const bayH = H - 0.34;
    B(xBay, (0.34 + H) / 2, bz, bw, bayH, 0.36, wall);
    B(xBay, 0.32, bz + 0.02, bw + 0.10, 0.22, 0.44, trim);
    B(xBay, H + 0.02, bz, bw + 0.09, 0.09, 0.44, trim);
    const nBayWin = useFacade ? 2 : 3;
    for (let i = 0; i < nBayWin; i++) {
      const off = nBayWin === 3 ? (i - 1) * bw * 0.29 : (i - 0.5) * bw * 0.44;
      fWin(xBay + off, wy, bz + 0.19, bw * (nBayWin === 3 ? 0.22 : 0.30), Math.min(0.62, bayH * 0.58), glassHex(i));
    }
    sWin(baySide, xBay + baySide * bw / 2, wy, bz, 0.36, 0.46, glassHex(4));
    sWin(-baySide, xBay - baySide * bw / 2, wy, bz, 0.36, 0.46, glassHex(5));

    // door, raised stoop, steps, piers and porch canopy
    const stoopY = useFacade ? 0.06 : 0.30;
    const doorW = useFacade ? 0.38 : 0.44;
    const doorH = useFacade ? Math.min(0.92, H * 0.65) : Math.min(0.88, H - stoopY - 0.20);
    const doorBase = useFacade ? 0 : stoopY;
    door(xDoor, doorBase, zf, doorW, doorH, useFacade ? '#e6e1d5' : doorC, useFacade);
    if (useFacade) {
      B(xDoor, 0.03, zf + 0.30, 0.82, 0.06, 0.62, trim);
      steps(xDoor, zf + 0.62, 0.06, 2, 0.74, trim);
    } else {
      B(xDoor, stoopY - 0.05, zf + 0.44, 1.08, 0.11, 0.78, trim);
      steps(xDoor, zf + 0.80, stoopY, 3, 0.90, trim);
    }
    const py = useFacade ? H * 0.84 : stoopY + doorH + 0.20;
    if (useFacade) {
      for (const s of [-1, 1]) B(xDoor + s * 0.38, (0.06 + py) / 2, zf + 0.54, 0.10, py - 0.06, 0.10, trim);
      B(xDoor, py, zf + 0.32, 0.90, 0.10, 0.66, roofA);
      if (!lite) B(xDoor, py - 0.02, zf + 0.64, 0.92, 0.06, 0.06, trim);
      contactFront(xDoor, py - 0.04, zf + 0.006, 0.90, 0.12, '#7a4a38', '#2e211c', 0);
    } else {
      for (const s of [-1, 1]) B(xDoor + s * 0.48, (stoopY + py) / 2, zf + 0.76, 0.15, py - stoopY, 0.15, trim);
      B(xDoor, py, zf + 0.48, 1.22, 0.12, 1.02, roofA);
      if (!lite) {
        B(xDoor, py + 0.05, zf + 0.99, 1.26, 0.08, 0.10, trim);
        B(xDoor, py - 0.04, zf + 0.84, 1.06, 0.08, 0.08, trim);
      }
      contactFront(xDoor, py - 0.02, zf + 0.006, 1.22, 0.12, wall, shade(wall, -0.42), wallSurf);
      contactFront(xDoor, stoopY + 0.10, zf + 0.006, 1.08, 0.10, shade(wall, -0.42), wall, wallSurf);
    }

    // low hipped roof, wide eaves
    const rise = 0.72;
    hipRoof(0, 0, w, d, H, rise, 0.50, roofA, roofB, 0.3);

    // front dormer on the front slope: box with a window and a small gable roof
    const dx = useFacade ? 0 : xBay * 0.9, dz = zf - 0.58, dy = H + 0.18;
    B(dx, dy + 0.18, dz, bw * 0.70, 0.52, 0.64, wall);
    fWin(dx, dy + 0.22, dz + 0.32, bw * 0.46, 0.30, glassHex(7));
    if (clay) B(dx, dy + 0.52, dz, bw * 0.82, 0.12, 0.78, roofB);
    else {
      const mw = bw * 0.40, md = 0.42, my = dy + 0.36;
      const prevSurf = m.realSurf;
      m.realSurf = 3;
      m.quadN([dx - mw, my, dz + md], [dx - mw, my, dz - md], [dx, my + 0.20, dz - md], [dx, my + 0.20, dz + md], roofB, -1, 1, 0);
      m.quadN([dx + mw, my, dz - md], [dx + mw, my, dz + md], [dx, my + 0.20, dz + md], [dx, my + 0.20, dz - md], roofB, 1, 1, 0);
      m.realSurf = prevSurf;
      B(dx, my + 0.20, dz, 0.1, 0.08, 0.90, roofA);
    }

    // side windows and chimney
    const sy = H * 0.58;
    sWin(1, w / 2, sy, -d * 0.18, 0.48, 0.46, glassHex(9));
    sWin(-1, -w / 2, sy, -d * 0.18, 0.48, 0.46, glassHex(10));
    chimney(-baySide * w * 0.26, -d * 0.14, H + rise * 0.2, H + rise + 0.46);
    B(0, 0.09, -zf - 0.16, 0.9, 0.16, 0.4, trim);
    return;
  }

  // ---- two-flat: tall, entry porch one side, projecting two-storey bay other
  // side, flat roof with cornice, and stacked wooden porches at the back
  if (era.houseType === 'twflat') {
    const xBay = baySide * w * 0.20;
    const xDoor = -baySide * w * 0.28;
    B(0, H / 2, 0, w, H, d, wall);
    B(0, 0.14, 0, w + 0.09, 0.28, d + 0.09, trim);
    B(0, fh, 0, w + 0.07, 0.10, d + 0.07, trim);
    B(0, H - 0.12, 0, w + 0.1, 0.14, d + 0.1, trim);

    // projecting bay on one side, two storeys of windows
    const bw = w * 0.52, bz = zf + 0.18;
    B(xBay, (0.28 + H) / 2, bz, bw, H - 0.28, 0.40, wall);
    B(xBay, 0.28, bz + 0.01, bw + 0.10, 0.26, 0.46, trim);
    B(xBay, H - 0.13, bz + 0.01, bw + 0.12, 0.16, 0.48, trim);
    for (let f = 0; f < 2; f++) {
      const wy = f * fh + fh * 0.55;
      for (let i = 0; i < 2; i++) fWin(xBay + (i - 0.5) * bw * 0.46, wy, bz + 0.21, bw * 0.36, fh * 0.44, glassHex(f * 2 + i));
      sWin(baySide, xBay + baySide * bw / 2, wy, bz, 0.36, fh * 0.40, glassHex(f + 5));
      sWin(-baySide, xBay - baySide * bw / 2, wy, bz, 0.36, fh * 0.40, glassHex(f + 6));
    }

    // entry porch on the other side: stoop, steps, full-height posts, balcony
    const pw = w * 0.36, py0 = 0.28;
    B(xDoor, py0 / 2, zf + 0.44, pw, py0, 0.78, trim);
    steps(xDoor, zf + 0.82, py0, 3, pw * 0.82, trim);
    const dh = Math.min(0.88, fh - 0.36);
    door(xDoor, py0, zf, 0.44, dh, doorC);
    B(xDoor, fh + 0.20, zf + 0.44, pw, 0.10, 0.78, roofB);
    door(xDoor, fh + 0.28, zf, 0.44, dh, doorC);
    for (const s of [-1, 1]) B(xDoor + s * (pw / 2 - 0.08), (py0 + H) / 2, zf + 0.76, 0.15, H - py0, 0.15, trim);
    if (!lite || clay) {
      B(xDoor, fh + 0.54, zf + 0.80, pw, 0.07, 0.06, trim);
      for (let i = 0; i < 4; i++) B(xDoor - pw / 2 + 0.1 + i * (pw - 0.2) / 3, fh + 0.42, zf + 0.80, 0.05, 0.24, 0.05, trim);
    }
    B(xDoor, H + 0.08, zf + 0.40, pw + 0.18, 0.11, 0.94, roofA);
    if (!lite) B(xDoor, H + 0.10, zf + 0.86, pw + 0.22, 0.09, 0.10, trim);
    contactFront(xDoor, fh + 0.16, zf + 0.006, pw, 0.10, wall, shade(wall, -0.42), wallSurf);
    contactFront(xDoor, H + 0.04, zf + 0.006, pw + 0.18, 0.10, wall, shade(wall, -0.42), wallSurf);
    contactFront(xDoor, py0 + 0.10, zf + 0.006, pw, 0.10, shade(wall, -0.42), wall, wallSurf);

    // a window on the main wall beside the bay, on both floors
    const wx2 = -baySide * w * 0.14;
    for (let f = 0; f < 2; f++) fWin(wx2, f * fh + fh * 0.55, zf, w * 0.13, fh * 0.42, glassHex(11 + f));
    for (const s of [1, -1]) for (let f = 0; f < 2; f++) sWin(s, s * w / 2, f * fh + fh * 0.55, -d * 0.12, 0.50, fh * 0.42, glassHex(13 + f));

    // flat roof, parapet and a cornice with dentils
    B(0, H + 0.06, 0, w + 0.08, 0.12, d + 0.08, roofA);
    const ph = 0.28;
    B(0, H + 0.06 + ph / 2, zf - 0.02, w + 0.1, ph, 0.12, wall);
    B(0, H + 0.06 + ph / 2, -zf + 0.02, w + 0.1, ph, 0.12, wall);
    B(w / 2 - 0.02, H + 0.06 + ph / 2, 0, 0.12, ph, d + 0.1, wall);
    B(-w / 2 + 0.02, H + 0.06 + ph / 2, 0, 0.12, ph, d + 0.1, wall);
    B(0, H + 0.18, zf + 0.14, w + 0.30, 0.20, 0.30, trim);
    B(0, H + 0.18, -zf - 0.14, w + 0.30, 0.20, 0.30, trim);
    B(w / 2 + 0.14, H + 0.18, 0, 0.30, 0.20, d + 0.30, trim);
    B(-w / 2 - 0.14, H + 0.18, 0, 0.30, 0.20, d + 0.30, trim);
    if (!lite) for (let i = 0; i < 6; i++) B(-w / 2 + 0.24 + i * (w - 0.48) / 5, H - 0.02, zf + 0.14, 0.16, 0.12, 0.12, trim);
    if (!lite || clay) B(0, H + 0.34, d * 0.2, 0.7, 0.5, 0.7, wallAlt);

    // stacked back porches: two decks, rails, posts and a porch roof
    const pwB = w * 0.74, pdB = 0.86, pz = -zf - pdB / 2;
    for (let f = 0; f < 2; f++) {
      const fy = f === 0 ? 0.26 : fh + 0.18;
      B(0, fy, pz, pwB, 0.09, pdB, roofB);
      doorBack(0, fy + 0.03, -zf, 0.42, 0.78, doorC);
      if (!lite || clay) {
        for (const s of [-1, 1]) B(s * pwB / 2, fy + 0.38, pz, 0.06, 0.07, pdB, trim);
        B(0, fy + 0.38, pz - pdB / 2 + 0.03, pwB, 0.07, 0.06, trim);
        for (let i = 0; i < 3; i++) B(-pwB / 2 + 0.15 + i * (pwB - 0.3) / 2, fy + 0.21, pz - pdB / 2 + 0.03, 0.05, 0.30, 0.05, trim);
      }
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) B(sx * (pwB / 2 - 0.06), H / 2, pz + sz * (pdB / 2 - 0.06), 0.10, H, 0.10, trim);
    B(0, H + 0.14, pz, pwB + 0.16, 0.10, pdB + 0.18, roofA);
    chimney(w * 0.28, -d * 0.2, H + 0.2, H + 1.35);
    return;
  }

  // ---- greystone: stone front, rusticated base, two-storey bay, raised stone
  // stoop, heavy stone lintels and sills, low parapet with coping and a pediment
  if (era.houseType === 'greystone') {
    const bw = w * 0.54, xBay = -baySide * w * 0.16, xDoor = baySide * w * 0.30;
    B(0, H / 2, 0, w, H, d, wall);
    B(0, 0.36, 0, w + 0.08, 0.72, d + 0.08, wallAlt);
    if (!lite) for (let i = 0; i < 3; i++) {
      B(0, 0.16 + i * 0.22, zf + 0.06, w + 0.09, 0.035, 0.03, trim);
      B(w / 2 + 0.055, 0.16 + i * 0.22, 0, 0.03, 0.035, d + 0.09, trim);
      B(-w / 2 - 0.055, 0.16 + i * 0.22, 0, 0.03, 0.035, d + 0.09, trim);
    }
    B(0, 0.74, 0, w + 0.10, 0.06, d + 0.10, trim);
    const bz = zf + 0.16;
    B(xBay, (0.28 + H) / 2, bz, bw, H - 0.28, 0.36, wall);
    B(xBay, 0.28, bz + 0.01, bw + 0.12, 0.28, 0.42, wallAlt);
    B(xBay, H - 0.12, bz + 0.01, bw + 0.14, 0.20, 0.46, trim);
    for (let f = 0; f < 2; f++) {
      const wy = f * fh + fh * 0.55;
      for (let i = 0; i < 2; i++) fWin(xBay + (i - 0.5) * bw * 0.48, wy, bz + 0.19, bw * 0.32, fh * 0.50, glassHex(f * 2 + i));
      sWin(1, xBay + bw / 2, wy, bz, 0.36, fh * 0.45, glassHex(f + 7));
      sWin(-1, xBay - bw / 2, wy, bz, 0.36, fh * 0.45, glassHex(f + 8));
    }
    const stoopY = 0.40, dh = Math.min(0.88, fh - 0.40);
    door(xDoor, stoopY, zf, 0.44, dh, doorC);
    B(xDoor, stoopY / 2, zf + 0.44, 1.02, stoopY, 0.80, wallAlt);
    steps(xDoor, zf + 0.82, stoopY, 3, 0.86, trim);
    contactFront(xDoor, stoopY + 0.10, zf + 0.006, 1.02, 0.10, shade(wall, -0.42), wall, wallSurf);
    if (!lite || clay) for (const s of [-1, 1]) B(xDoor + s * 0.52, stoopY / 2 + 0.08, zf + 0.44, 0.12, stoopY + 0.16, 0.84, wallAlt);
    fWin(xDoor, fh + fh * 0.55, zf, 0.52, fh * 0.50, glassHex(9));
    const xw = baySide * w * 0.12;
    for (let f = 0; f < 2; f++) fWin(xw, f * fh + fh * 0.55, zf, w * 0.16, fh * 0.46, glassHex(10 + f));
    for (const s of [1, -1]) for (let f = 0; f < 2; f++) sWin(s, s * w / 2, f * fh + fh * 0.55, -d * 0.1, 0.50, fh * 0.46, glassHex(12 + f));
    B(0, fh, 0, w + 0.06, 0.10, d + 0.06, trim);

    // flat stone roof with coping, cornice and a small raised pediment
    B(0, H + 0.05, 0, w + 0.08, 0.1, d + 0.08, roofA);
    B(0, H + 0.17, zf + 0.10, w + 0.26, 0.20, 0.26, trim);
    B(0, H + 0.17, -zf - 0.10, w + 0.26, 0.20, 0.26, trim);
    B(w / 2 + 0.10, H + 0.17, 0, 0.26, 0.20, d + 0.26, trim);
    B(-w / 2 - 0.10, H + 0.17, 0, 0.26, 0.20, d + 0.26, trim);
    B(0, H + 0.44, zf - 0.03, w, 0.38, 0.1, wall);
    B(0, H + 0.44, -zf + 0.03, w, 0.38, 0.1, wall);
    B(w / 2 - 0.03, H + 0.44, 0, 0.1, 0.38, d, wall);
    B(-w / 2 + 0.03, H + 0.44, 0, 0.1, 0.38, d, wall);
    B(0, H + 0.65, zf - 0.03, w + 0.1, 0.08, 0.16, trim);
    B(0, H + 0.65, -zf + 0.03, w + 0.1, 0.08, 0.16, trim);
    B(w / 2 - 0.03, H + 0.65, 0, 0.16, 0.08, d + 0.1, trim);
    B(-w / 2 + 0.03, H + 0.65, 0, 0.16, 0.08, d + 0.1, trim);
    if (!lite || clay) {
      B(xBay, H + 0.82, zf - 0.02, bw * 0.7, 0.30, 0.14, wall);
      B(xBay, H + 1.00, zf - 0.02, bw * 0.78, 0.08, 0.2, trim);
    }
    chimney(-baySide * w * 0.26, -d * 0.18, H + 0.4, H + 1.3);
    return;
  }

  // ---- frame or stucco house: one and a half storeys on a stone base, front
  // or side gable, full-width front porch with posts and steps, chimney.
  // ---- small cottage: one storey, front gable, small stoop and canopy.
  if (era.houseType === 'frame' || era.houseType === 'cottage') {
    const isFrame = era.houseType === 'frame';
    const frontGable = era.gable !== 'side';
    B(0, H / 2, 0, w, H, d, wall);
    B(0, 0.16, 0, w + 0.08, 0.32, d + 0.08, stone);
    if (!lite) B(0, H - 0.04, 0, w + 0.05, 0.08, d + 0.05, trim);
    const wy = H * 0.56;
    if (frontGable) {
      const xDoor = -baySide * w * 0.26;
      const rise = isFrame ? 1.05 : 0.92;
      gable(0, 0, w, d, H, rise, isFrame ? 0.38 : 0.34, roofA, roofB, true, wall);
      fWin(0, H + (isFrame ? 0.42 : 0.36), zf, isFrame ? 0.38 : 0.34, isFrame ? 0.32 : 0.30, glassHex(4));
      fWin(baySide * w * 0.06, wy, zf, w * 0.20, isFrame ? 0.50 : 0.46, glassHex(1));
      fWin(baySide * w * 0.31, wy, zf, w * 0.16, isFrame ? 0.50 : 0.46, glassHex(2));
      if (isFrame) {
        // full-width front porch under the gable
        const py = 0.28, pd = 0.86;
        B(0, py / 2, zf + pd / 2, w * 0.90, py, pd, stone);
        for (const s of [-1, 1]) B(s * (w * 0.90 / 2 - 0.14), (py + H - 0.04) / 2, zf + pd - 0.10, 0.14, H - 0.04 - py, 0.14, trim);
        B(0, H - 0.02, zf + pd / 2, w * 0.96, 0.10, pd + 0.10, roofA);
        if (!lite) B(0, H + 0.02, zf + pd - 0.04, w * 0.98, 0.07, 0.08, trim);
        steps(xDoor, zf + pd, py, 3, 0.92, trim);
        door(xDoor, py, zf, 0.44, Math.min(0.86, H - py - 0.08), doorC);
        contactFront(xDoor, H - 0.08, zf + 0.006, w * 0.96, 0.12, wall, shade(wall, -0.42), wallSurf);
        contactFront(xDoor, py + 0.10, zf + 0.006, w * 0.90, 0.10, shade(wall, -0.42), wall, wallSurf);
      } else {
        door(xDoor, 0.18, zf, 0.42, Math.min(0.86, H - 0.18 - 0.08), doorC);
        B(xDoor, 0.14, zf + 0.4, 0.88, 0.16, 0.72, stone);
        steps(xDoor, zf + 0.76, 0.22, 2, 0.78, trim);
        const py = H - 0.08;
        B(xDoor, py, zf + 0.34, 0.98, 0.09, 0.72, roofA);
        for (const s of [-1, 1]) B(xDoor + s * 0.38, py - 0.24, zf + 0.64, 0.09, 0.48, 0.09, trim);
        if (!lite) B(xDoor, py + 0.04, zf + 0.70, 1.02, 0.07, 0.08, trim);
        contactFront(xDoor, py - 0.02, zf + 0.006, 0.98, 0.12, wall, shade(wall, -0.42), wallSurf);
        contactFront(xDoor, 0.18 + 0.10, zf + 0.006, 0.88, 0.10, shade(wall, -0.42), wall, wallSurf);
      }
      for (const s of [-1, 1]) sWin(s, s * w / 2, wy, -d * 0.12, 0.44, 0.44, glassHex(3));
      chimney(baySide * w * 0.28, -d * 0.12, H + rise * 0.2, H + rise + 0.30);
    } else {
      // side gable frame house with a full shallow front porch
      const rise = 0.98;
      gable(0, 0, w, d, H, rise, 0.40, roofA, roofB, false, wall);
      const py = H + 0.02, pd = 0.90;
      B(0, 0.22, zf + pd / 2, w * 0.88, 0.18, pd, stone);
      for (const s of [-1, 1]) B(s * (w * 0.88 / 2 - 0.16), (0.22 + py - 0.06) / 2, zf + pd - 0.12, 0.14, py - 0.06 - 0.22, 0.14, trim);
      B(0, py, zf + pd / 2, w * 0.96, 0.10, pd + 0.10, roofA);
      if (!lite) B(0, py + 0.04, zf + pd - 0.04, w * 0.98, 0.07, 0.08, trim);
      contactFront(0, py - 0.04, zf + 0.006, w * 0.96, 0.12, wall, shade(wall, -0.42), wallSurf);
      contactFront(0, 0.22 + 0.10, zf + 0.006, w * 0.88, 0.10, shade(wall, -0.42), wall, wallSurf);
      door(0, 0.30, zf, 0.44, Math.min(0.86, H - 0.30 - 0.04), doorC);
      fWin(-w * 0.28, 0.66, zf, w * 0.20, 0.46, glassHex(1));
      fWin(w * 0.28, 0.66, zf, w * 0.20, 0.46, glassHex(2));
      steps(0, zf + pd, 0.30, 3, 0.86, trim);
      for (const s of [-1, 1]) sWin(s, s * w / 2, wy, -d * 0.12, 0.44, 0.44, glassHex(3));
      chimney(-w * 0.28, -d * 0.12, H + rise * 0.2, H + rise + 0.30);
    }
    return;
  }

  // ---- bigger ridge houses on long lots: front porch, bay and stepped windows
  // with three roof shapes: front gable, big hip with dormer, and a corner tower
  if (era.houseType === 'ridge') {
    const kind = era.style || 'gable';
    const xDoor = -baySide * w * 0.26;
    B(0, H / 2, 0, w, H, d, wall);
    B(0, 0.13, 0, w + 0.1, 0.26, d + 0.1, trim);
    B(0, fh, 0, w + 0.07, 0.09, d + 0.07, trim);
    if (!lite) B(0, H - 0.06, 0, w + 0.08, 0.11, d + 0.08, trim);

    // full-width raised front porch under its own shallow roof
    const py = 0.28;
    B(0, py / 2 + 0.02, zf + 0.5, w * 0.92, py, 1.02, trim);
    steps(xDoor, zf + 1.02, py, 3, 1.02, trim);
    for (const px of [-w * 0.4, -w * 0.14, w * 0.14, w * 0.4]) B(px, py + (H - py) / 2, zf + 0.94, 0.13, H - py, 0.13, trim);
    B(0, H - 0.06, zf + 0.5, w * 0.94, 0.11, 1.14, roofA);
    if (!lite) B(0, H - 0.02, zf + 1.04, w * 0.96, 0.08, 0.08, trim);
    contactFront(0, H - 0.08, zf + 0.006, w * 0.94, 0.12, wall, shade(wall, -0.42), wallSurf);
    contactFront(0, py + 0.10, zf + 0.006, w * 0.92, 0.10, shade(wall, -0.42), wall, wallSurf);
    if (!lite || clay) {
      B(0, py + 0.44, zf + 0.94, w * 0.86, 0.06, 0.06, trim);
      for (const rxp of [-w * 0.27, 0, w * 0.27]) B(rxp, py + 0.34, zf + 0.94, w * 0.24, 0.06, 0.06, trim);
    }

    // door and windows
    door(xDoor, py + 0.02, zf, 0.46, Math.min(0.88, fh - 0.36), doorC);
    for (let f = 0; f < floors; f++) {
      const wy = f * fh + fh * 0.55;
      if (f === 0) {
        fWin(baySide * w * 0.12, wy, zf, w * 0.17, fh * 0.46, glassHex(f * 5));
        fWin(baySide * w * 0.34, wy, zf, w * 0.17, fh * 0.46, glassHex(f * 5 + 1));
      } else {
        for (let i = 0; i < 3; i++) fWin((i - 1) * w * 0.28, wy, zf, w * 0.16, fh * 0.46, glassHex(f * 5 + i));
      }
    }
    for (const s of [1, -1]) for (let f = 0; f < floors; f++) {
      sWin(s, s * w / 2, f * fh + fh * 0.55, -d * 0.16, 0.46, fh * 0.44, glassHex(20 + f));
      sWin(s, s * w / 2, f * fh + fh * 0.55, d * 0.16, 0.4, fh * 0.42, glassHex(30 + f));
    }

    if (kind === 'hip') {
      const rise = 1.05;
      hipRoof(0, 0, w, d, H, rise, 0.48, roofA, roofB, 0.32);
      // front dormer
      const dz = zf - 0.62, dy = H + 0.26;
      B(0, dy + 0.2, dz, 0.86, 0.52, 0.66, wall);
      fWin(0, dy + 0.24, dz + 0.33, 0.5, 0.3, glassHex(41));
      if (clay) B(0, dy + 0.54, dz, 1.04, 0.12, 0.8, roofB);
      else {
        const prevSurf = m.realSurf;
        m.realSurf = 3;
        m.quadN([-0.52, dy + 0.46, dz + 0.4], [-0.52, dy + 0.46, dz - 0.4], [0, dy + 0.74, dz - 0.4], [0, dy + 0.74, dz + 0.4], roofB, -1, 1, 0);
        m.quadN([0.52, dy + 0.46, dz - 0.4], [0.52, dy + 0.46, dz + 0.4], [0, dy + 0.74, dz + 0.4], [0, dy + 0.74, dz - 0.4], roofB, 1, 1, 0);
        m.realSurf = prevSurf;
        B(0, dy + 0.74, dz, 0.1, 0.08, 0.88, roofA);
      }
      chimney(baySide * w * 0.28, -d * 0.18, H + 0.3, H + 1.45);
    } else if (kind === 'tower') {
      const rise = 0.98;
      hipRoof(-baySide * 0.25, -0.35, w * 0.86, d * 0.88, H, rise, 0.46, roofA, roofB, 0.3);
      // round corner tower with a tall conical roof
      const tx = baySide * (w / 2 - 0.34), tz = zf - 0.22, th = H + 1.5;
      if (clay) {
        if (realistic) m.realSurf = wallSurf;
        m.cylinder(tx, 0.02, tz, 0.62, th, 10, wall, 0.56);
        if (realistic) m.realSurf = 0;
        m.cylinder(tx, th - 0.18, tz, 0.7, 0.16, 10, trim);
        m.cylinder(tx, th, tz, 0.62, 0.12, 10, trim, 0.9);
        m.cone(tx, th + 0.1, tz, 0.92, 1.25, 8, roofB);
      } else {
        if (realistic) m.realSurf = wallSurf;
        m.cylinder(tx, 0.02, tz, 0.62, th, 10, wall, 0.56);
        if (realistic) m.realSurf = 0;
        m.cylinder(tx, th - 0.18, tz, 0.7, 0.16, 10, trim);
        m.cylinder(tx, th, tz, 0.62, 0.12, 10, trim, 0.9);
        m.cone(tx, th + 0.1, tz, 0.92, lite ? 1.1 : 1.35, lite ? 4 : 8, roofB);
      }
      for (let f = 0; f < floors; f++) {
        const wy = f * fh + fh * 0.55;
        if (clay) m.cpanel(tx - 0.0, wy, tz + 0.58, 0.3, 0.5, glassHex(50 + f), 1, shade(wall, -0.35));
        else {
          if (realistic) m.realSurf = 7;
          B(tx, wy, tz + 0.58, 0.3, 0.5, 0.1, glassHex(50 + f));
          if (realistic) m.realSurf = 0;
        }
      }
      B(tx, th + 0.3, tz, 0.07, 0.5, 0.07, trim);
      chimney(-baySide * w * 0.3, -d * 0.22, H + 0.4, H + 1.5);
    } else {
      const rise = 1.2;
      gable(0, 0, w, d, H, rise, 0.4, roofA, roofB, true, wall);
      // attic window and gable trim
      fWin(0, H + 0.55, zf, 0.44, 0.4, glassHex(42));
      if (!lite) {
        B(0, H + 0.2, zf + 0.03, w * 0.6, 0.07, 0.08, trim);
        B(0, H + rise - 0.08, zf + 0.08, 0.3, 0.16, 0.12, trim);
      }
      chimney(baySide * w * 0.28, -d * 0.2, H + 0.4, H + rise + 0.45);
    }
    return;
  }

  // ---- corner store: glass shopfront, awning, big sign with block lettering,
  // flats above, flat roof with cornice and parapet
  if (era.houseType === 'store') {
    B(0, H / 2, 0, w, H, d, wall);
    B(0, 0.12, 0, w + 0.09, 0.24, d + 0.09, trim);
    B(0, fh, 0, w + 0.08, 0.11, d + 0.08, trim);
    const gw = w * 0.72, gx = -w * 0.07, gh = fh * 0.64, gy = 0.12 + fh * 0.5;
    if (clay) {
      m.cpanel(gx, gy, zf, gw, gh, glassHex(1), 1, shade(wall, -0.35));
      for (let i = 1; i < 3; i++) B(gx - gw / 2 + i * gw / 3, gy, zf + 0.08, 0.08, gh, 0.08, trim);
    } else {
      B(gx, gy, zf + 0.02, gw + 0.14, gh + 0.12, 0.07, trim);
      if (realistic) m.realSurf = 7;
      B(gx, gy, zf + 0.055, gw, gh, 0.07, glassHex(1));
      if (realistic) m.realSurf = 0;
      for (let i = 1; i < 3; i++) B(gx - gw / 2 + i * gw / 3, gy, zf + 0.095, 0.07, gh, 0.04, trim);
      B(gx, gy + gh * 0.42, zf + 0.095, gw, 0.05, 0.04, trim);
    }
    const xDoor = w * 0.36;
    door(xDoor, 0.12, zf, 0.44, Math.min(0.8, fh - 0.4), doorC);
    const ay = 0.12 + fh * 0.93;
    const awn = neon ? shade(era.awning || '#3f6a58', -0.72) : (era.awning || '#3f6a58');
    B(gx, ay, zf + 0.17, gw + 0.2, 0.09, 0.36, awn);
    B(gx, ay - 0.18, zf + 0.35, gw + 0.16, 0.24, 0.05, awn);
    contactFront(gx, ay - 0.04, zf + 0.006, gw + 0.2, 0.12, wall, shade(wall, -0.42), wallSurf);
    contactFront(xDoor, 0.12 + 0.10, zf + 0.006, 0.44, 0.10, shade(wall, -0.42), wall, wallSurf);

    // sign board with block lettering
    const sy = fh + 0.28;
    const signC = neon ? shade(era.sign || '#ead9a8', -0.62) : (era.sign || '#ead9a8');
    const signT = neon ? ((style.neonSigns && style.neonSigns[0]) || '#ff3fa4') : (era.signText || '#8f2f25');
    B(0, sy, zf + 0.07, w * 0.86, 0.42, 0.12, trim);
    B(0, sy, zf + 0.13, w * 0.82, 0.34, 0.06, signC);
    if (!lite) for (let i = 0; i < 7; i++) {
      if (i === 3) continue;
      B(-w * 0.32 + i * w * 0.095, sy, zf + 0.17, w * 0.055, 0.2, 0.03, signT);
    }
    // second shopfront + sign on the side street, so the corner reads from both streets
    {
      const xs = -w / 2, swz = d * 0.66;
      if (clay) {
        m.cpanel(xs - 0.02, gy, 0, swz, gh, glassHex(2), -1, shade(wall, -0.35));
        for (let i = 1; i < 3; i++) B(xs - 0.08, gy, -swz / 2 + i * swz / 3, 0.08, gh, 0.08, trim);
      } else {
        B(xs - 0.02, gy, 0, 0.07, gh + 0.12, swz + 0.14, trim);
        if (realistic) m.realSurf = 7;
        B(xs - 0.055, gy, 0, 0.07, gh, swz, glassHex(2));
        if (realistic) m.realSurf = 0;
        for (let i = 1; i < 3; i++) B(xs - 0.095, gy, -swz / 2 + i * swz / 3, 0.04, gh, 0.07, trim);
        B(xs - 0.095, gy + gh * 0.42, 0, 0.04, 0.05, swz, trim);
      }
      B(xs - 0.17, ay, 0, 0.36, 0.09, swz + 0.2, awn);
      B(xs - 0.35, ay - 0.18, 0, 0.05, 0.24, swz + 0.16, awn);
      B(xs - 0.07, sy, 0, 0.12, 0.42, d * 0.86, trim);
      B(xs - 0.13, sy, 0, 0.06, 0.34, d * 0.82, signC);
      if (!lite) for (let i = 0; i < 7; i++) {
        if (i === 3) continue;
        B(xs - 0.17, sy, -d * 0.32 + i * d * 0.095, 0.03, 0.2, d * 0.055, signT);
      }
    }
    for (let f = 1; f < floors; f++) {
      const wy = f * fh + fh * 0.55;
      for (const wx of [-w * 0.3, 0, w * 0.3]) fWin(wx, wy, zf, w * 0.2, fh * 0.46, glassHex(f * 3 + wx));
      for (const s of [1, -1]) sWin(s, s * w / 2, wy, 0, 0.6, fh * 0.44, glassHex(9 + f));
    }
    B(0, H + 0.06, 0, w + 0.08, 0.12, d + 0.08, roofA);
    B(0, H + 0.16, zf + 0.1, w + 0.26, 0.18, 0.24, trim);
    B(0, H + 0.16, -zf - 0.1, w + 0.26, 0.18, 0.24, trim);
    B(w / 2 + 0.1, H + 0.16, 0, 0.24, 0.18, d + 0.24, trim);
    B(-w / 2 - 0.1, H + 0.16, 0, 0.24, 0.18, d + 0.24, trim);
    B(0, H + 0.42, zf - 0.03, w, 0.34, 0.1, wall);
    B(0, H + 0.42, -zf + 0.03, w, 0.34, 0.1, wall);
    B(w / 2 - 0.03, H + 0.42, 0, 0.1, 0.34, d, wall);
    B(-w / 2 + 0.03, H + 0.42, 0, 0.1, 0.34, d, wall);
    if (!lite || clay) B(w * 0.18, H + 0.35, -d * 0.15, 0.7, 0.5, 0.7, wallAlt);
    return;
  }

  // ---- church: stone nave with a steep front gable, tall windows, big door and
  // a square bell tower with a spire and a cross
  if (era.houseType === 'church') {
    B(0, H / 2, 0, w, H, d, wall);
    B(0, 0.16, 0, w + 0.12, 0.32, d + 0.12, trim);
    const rise = 2.0;
    gable(0, 0, w, d, H, rise, 0.4, roofA, roofB, true, wall);
    fWin(0.25, H * 0.62, zf, 0.95, 1.2, glassHex(1));
    B(0.25, H * 0.62 + 0.68, zf + 0.04, 0.62, 0.16, 0.08, trim);
    fWin(0, H + 0.62, zf, 0.62, 0.62, glassHex(2));
    door(0.2, 0.28, zf, 0.6, 1.05, doorC);
    B(0.2, 0.14, zf + 0.5, 1.5, 0.28, 0.9, trim);
    steps(0.2, zf + 0.96, 0.42, 3, 1.3, trim);
    contactFront(0.2, 0.28 + 0.10, zf + 0.006, 1.5, 0.10, shade(wall, -0.42), wall, wallSurf);
    if (!lite) for (const s of [-1, 1]) for (const z of [-d * 0.3, 0, d * 0.3]) B(s * (w / 2 + 0.03), H * 0.45, z, 0.16, H * 0.9, 0.4, trim);
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) sWin(s, s * w / 2, H * 0.58, -d * 0.3 + i * d * 0.3, 0.5, 1.15, glassHex(10 + i));

    // bell tower at the left front corner, standing proud of the front wall
    const tx = -w / 2 + 0.78, tz = zf - 0.2, tw = 1.32, th = H + 2.7;
    B(tx, th / 2, tz, tw, th, tw, wall);
    B(tx, 0.16, tz, tw + 0.12, 0.32, tw + 0.12, trim);
    B(tx, H * 0.98, tz, tw + 0.08, 0.1, tw + 0.08, trim);
    B(tx, th - 0.05, tz, tw + 0.18, 0.16, tw + 0.18, trim);
    if (realistic) m.realSurf = 7;
    B(tx, th - 0.6, tz + tw / 2 + 0.01, 0.5, 0.72, 0.08, neon ? shade(era.window, -0.6) : era.window);
    B(tx - tw / 2 - 0.01, th - 0.6, tz, 0.08, 0.72, 0.5, neon ? shade(era.window, -0.6) : era.window);
    if (realistic) m.realSurf = 0;
    door(tx, 0.24, tz + tw / 2, 0.4, 0.72, doorC);
    if (clay) {
      B(tx, th + 0.5, tz, tw * 0.7, 0.9, tw * 0.7, roofB);
      B(tx, th + 1.05, tz, tw * 0.32, 0.8, tw * 0.32, roofB);
    } else {
      m.cone(tx, th + 0.06, tz, tw * 0.68, 2.0, 4, roofB);
    }
    const crossY = th + (clay ? 1.55 : 2.12);
    B(tx, crossY + 0.35, tz, 0.08, 0.7, 0.08, trim);
    B(tx, crossY + 0.46, tz, 0.36, 0.08, 0.08, trim);
    B(w * 0.25, H + rise * 0.72, -d * 0.25, 0.3, 0.7, 0.3, trim);
    return;
  }

  // ---- school: two-storey brick block with tall classroom windows, central
  // stone entrance bay, steps, cupola and flagpole
  if (era.houseType === 'school') {
    B(0, H / 2, 0, w, H, d, wall);
    B(0, 0.15, 0, w + 0.12, 0.3, d + 0.12, trim);
    B(0, fh, 0, w + 0.06, 0.08, d + 0.06, trim);
    const cols = 5, ew = 1.5, ez = zf + 0.22;
    for (let f = 0; f < floors; f++) {
      for (let c = 0; c < cols; c++) {
        if (c === 2 && f === 0) continue;
        const wx = -w / 2 + (c + 0.5) * (w / cols);
        fWin(wx, f * fh + fh * 0.55, zf, w * 0.115, fh * 0.55, glassHex(f * 7 + c));
      }
      for (const s of [1, -1]) for (let c = 0; c < 3; c++) sWin(s, s * w / 2, f * fh + fh * 0.55, -d * 0.3 + c * d * 0.3, 0.65, fh * 0.5, glassHex(20 + f * 3 + c));
    }
    B(0, (fh + 0.5) / 2 + 0.1, ez, ew, fh + 0.9, 0.44, wallAlt);
    B(0, fh + 0.58, ez + 0.02, ew + 0.18, 0.16, 0.5, trim);
    B(0, 0.2, ez + 0.02, ew + 0.12, 0.4, 0.52, trim);
    door(-0.3, 0.34, ez + 0.22, 0.42, 0.8, doorC);
    door(0.3, 0.34, ez + 0.22, 0.42, 0.8, doorC);
    B(0, 0.2, zf + 0.6, 2.1, 0.28, 0.8, trim);
    steps(0, zf + 0.98, 0.34, 3, 1.9, trim);
    contactFront(0, 0.34 + 0.10, ez + 0.226, 1.0, 0.10, shade(wall, -0.42), wall, wallSurf);
    B(0, fh + 1.0, ez + 0.06, ew * 0.8, 0.2, 0.12, trim);
    B(0, H + 0.06, 0, w + 0.08, 0.12, d + 0.08, roofA);
    B(0, H + 0.17, zf + 0.1, w + 0.28, 0.2, 0.24, trim);
    B(0, H + 0.17, -zf - 0.1, w + 0.28, 0.2, 0.24, trim);
    B(w / 2 + 0.1, H + 0.17, 0, 0.24, 0.2, d + 0.24, trim);
    B(-w / 2 - 0.1, H + 0.17, 0, 0.24, 0.2, d + 0.24, trim);
    B(0, H + 0.42, zf - 0.03, w, 0.34, 0.1, wall);
    B(0, H + 0.42, -zf + 0.03, w, 0.34, 0.1, wall);
    B(w / 2 - 0.03, H + 0.42, 0, 0.1, 0.34, d, wall);
    B(-w / 2 + 0.03, H + 0.42, 0, 0.1, 0.34, d, wall);
    if (!lite || clay) {
      B(0, H + 0.9, 0, 1.1, 0.8, 1.1, wallAlt);
      B(0, H + 1.36, 0, 1.3, 0.14, 1.3, trim);
      B(0, H + 1.62, 0, 0.8, 0.4, 0.8, roofB);
      B(0, H + 2.5, zf - 0.2, 0.06, 2.8, 0.06, trim);
      B(0.3, H + 3.6, zf - 0.2, 0.55, 0.34, 0.04, neon ? shade(era.flag || '#8f2f25', -0.5) : (era.flag || '#8f2f25'));
    }
    return;
  }

  // Fallback: a plain brick box, so an unknown Chicago era still draws.
  B(0, H / 2, 0, w, H, d, wall);
  hipRoof(0, 0, w, d, H, 0.8, 0.36, roofA, roofB, 0.3);
}

export function addChicagoHouse(m, item, era, style, w, d, fh, H, r, seed) {
  addChicagoHouseBody(m, item, era, style, w, d, fh, H, r, seed);
  // Realistic brick and greystone houses: dark grey gutters on flat roofs and
  // thin downspouts down the two front corners. Sloped roofs already carry
  // their eave gutters in hipRoof/gable. No extra draw call or light.
  if (style.realistic) {
    const surf = chicagoWallSurf(era);
    // Thin soft contact line where the eave and gutter meet the wall. The
    // photo facade already carries its own eave, so only its sides get one.
    const useFacade = era.id === 'chi_bungalow' && era.houseType === 'bungalow';
    const sideSurf = useFacade ? 8 : surf;
    if (!m.baked && (surf === 1 || surf === 2 || surf === 4 || sideSurf === 8)) {
      const wall = era.wall;
      const dark = shade(wall, -0.45);
      const prev = m.realSurf;
      if (!useFacade) {
        m.realSurf = surf;
        m.quad([-w / 2, H - 0.12, d / 2 + 0.006], [w / 2, H - 0.12, d / 2 + 0.006], [w / 2, H - 0.02, d / 2 + 0.006], [-w / 2, H - 0.02, d / 2 + 0.006], wall, undefined, dark);
      }
      m.realSurf = sideSurf;
      for (const s of [-1, 1]) {
        const x = s * (w / 2 + 0.006);
        if (s > 0) m.quad([x, H - 0.12, d / 2], [x, H - 0.12, -d / 2], [x, H - 0.02, -d / 2], [x, H - 0.02, d / 2], wall, undefined, dark);
        else m.quad([x, H - 0.12, -d / 2], [x, H - 0.12, d / 2], [x, H - 0.02, d / 2], [x, H - 0.02, -d / 2], wall, undefined, dark);
      }
      m.realSurf = prev;
    }
    if (surf === 1 || surf === 2) {
      const gc = '#3f4445';
      const flat = era.houseType === 'twflat' || era.houseType === 'greystone' || era.houseType === 'store' || era.houseType === 'school';
      const topY = flat ? H + 0.16 : H - 0.06;
      const prev = m.realSurf;
      m.realSurf = 0;
      for (const s of [-1, 1]) {
        m.box(s * (w / 2 - 0.06), (topY + 0.12) / 2, d / 2 + 0.08, 0.06, topY - 0.12, 0.06, gc);
      }
      if (flat) {
        const hw = w / 2 + 0.14, hd = d / 2 + 0.14;
        m.box(0, topY, hd + 0.05, hw * 2 + 0.05, 0.065, 0.09, gc);
        m.box(0, topY, -hd - 0.05, hw * 2 + 0.05, 0.065, 0.09, gc);
        m.box(hw + 0.05, topY, 0, 0.09, 0.065, hd * 2 + 0.05, gc);
        m.box(-hw - 0.05, topY, 0, 0.09, 0.065, hd * 2 + 0.05, gc);
      }
      m.realSurf = prev;
    }
  }
  if (Array.isArray(item.win)) drawEditedWindows(m, item, era, style, w, d, fh, H);
}

// ---- street props ---------------------------------------------------------

export function addCar(m, item, style) {
  const clay = !!style.clay, lite = !!style.lowpoly, neon = !!style.neon;
  const key = item.form || 'grey';
  let base = CAR_COLORS[key] || CAR_COLORS.grey;
  if (neon) base = shade(base, -0.72);
  const dark = neon ? '#111218' : '#232527';
  const glass = neon ? '#1a2230' : '#2c3942';
  const chrome = neon ? '#3a3d42' : '#9a9b98';
  const s = item.scale || 1;
  m.origin(item.x, 0.02, item.z, item.rot || 0);
  const B = (x, y, z, sx, sy, sz, hex) => {
    if (clay) m.rbox(x, y, z, sx, sy, sz, hex, Math.min(0.07, Math.min(sx, sy, sz) * 0.25));
    else m.box(x, y, z, sx, sy, sz, hex);
  };
  const L = 2.2 * s, W = 0.86 * s;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) B(sx * (W / 2 - 0.02), 0.15, sz * L * 0.3, 0.12, 0.3, 0.42, dark);
  B(0, 0.36, 0, W, 0.3, L, base);
  B(0, 0.53, 0, W * 0.98, 0.1, L * 0.96, base);
  B(0, 0.66, -L * 0.05, W * 0.8, 0.3, L * 0.46, base);
  if (!lite) {
    B(0, 0.68, L * 0.18, W * 0.72, 0.22, 0.05, glass);
    B(0, 0.68, -L * 0.28, W * 0.7, 0.2, 0.05, glass);
    for (const sx of [-1, 1]) B(sx * W * 0.4, 0.68, -L * 0.05, 0.045, 0.2, L * 0.36, glass);
  } else {
    B(0, 0.68, -L * 0.05, W * 0.82, 0.2, L * 0.44, glass);
  }
  B(0, 0.28, L / 2 + 0.02, W * 0.94, 0.12, 0.1, chrome);
  B(0, 0.28, -L / 2 - 0.02, W * 0.94, 0.12, 0.1, chrome);
  for (const sx of [-1, 1]) {
    B(sx * W * 0.3, 0.42, L / 2 + 0.02, W * 0.2, 0.1, 0.06, neon ? '#ffe6b0' : '#f1e3b0');
    B(sx * W * 0.3, 0.42, -L / 2 - 0.02, W * 0.2, 0.1, 0.06, neon ? '#ff5a3a' : '#8f2b24');
  }
  m.origin(0, 0, 0, 0);
}

export function addTrack(m, item, style) {
  const clay = !!style.clay, lite = !!style.lowpoly, neon = !!style.neon;
  const s = item.scale || 1;
  const L = 7.5 * s;
  const ballast = neon ? '#17191c' : '#4b4a45';
  const tie = neon ? '#14110e' : '#3e3228';
  const rail = neon ? '#3b4047' : '#7c8084';
  m.origin(item.x, 0.02, item.z, item.rot || 0);
  const B = (x, y, z, sx, sy, sz, hex) => {
    if (clay) m.rbox(x, y, z, sx, sy, sz, hex, 0.03);
    else m.box(x, y, z, sx, sy, sz, hex);
  };
  B(0, 0.035, 0, 1.5, 0.07, L + 0.4, ballast);
  if (lite || clay) B(0, 0.075, 0, 1.1, 0.04, L, tie);
  else {
    const n = Math.max(2, Math.floor((L + 0.2) / 0.55));
    for (let i = 0; i < n; i++) B(0, 0.075, -(L + 0.2) / 2 + (i + 0.5) * ((L + 0.2) / n), 1.2, 0.045, 0.16, tie);
  }
  for (const sx of [-1, 1]) B(sx * 0.36, 0.115, 0, 0.055, 0.05, L, rail);
  m.origin(0, 0, 0, 0);
}

export function addPlatform(m, item, style) {
  const clay = !!style.clay, lite = !!style.lowpoly, neon = !!style.neon;
  const s = item.scale || 1;
  const L = 6.4 * s;
  const conc = neon ? '#2c3035' : '#8d8f8c';
  const concD = neon ? '#1f2327' : '#6e716e';
  const roofC = neon ? '#1d2723' : '#3d5a4f';
  const trim = neon ? '#4a4135' : '#d6c8a8';
  const blue = neon ? '#39b9df' : '#2f5a7d';
  const white = neon ? '#ffe6b0' : '#efe9da';
  m.origin(item.x, 0.02, item.z, item.rot || 0);
  const B = (x, y, z, sx, sy, sz, hex) => {
    if (clay) m.rbox(x, y, z, sx, sy, sz, hex, Math.min(0.08, Math.min(sx, sy, sz) * 0.22));
    else m.box(x, y, z, sx, sy, sz, hex);
  };
  // concrete platform, dark top and a yellow line on the track edge
  B(0, 0.09, 0, 1.25, 0.18, L, conc);
  B(0, 0.185, 0, 1.25, 0.02, L, concD);
  B(-0.52, 0.19, 0, 0.12, 0.02, L, neon ? '#7a6420' : '#d8b23a');
  // canopy posts and roof
  const cl = L * 0.72, postX = 0.42;
  const posts = Math.max(2, Math.round(cl / 1.6));
  for (let i = 0; i < posts; i++) B(postX, 0.7, -cl / 2 + (i / (posts - 1)) * cl, 0.1, 1.06, 0.1, trim);
  B(0.1, 1.28, 0, 1.5, 0.1, cl + 0.4, roofC);
  B(0.1, 1.22, 0, 1.36, 0.08, cl + 0.3, trim);
  if (!lite) {
    // station sign with block lettering at the street end
    const sz = L / 2 - 0.25;
    B(0.1, 0.86, sz, 0.08, 0.96, 0.08, trim);
    B(0.1, 0.45, sz, 0.08, 0.5, 0.08, trim);
    B(0.1, 1.12, sz + 0.06, 1.05, 0.42, 0.1, white);
    B(0.1, 1.12, sz + 0.115, 1.0, 0.36, 0.04, blue);
    for (let i = 0; i < 5; i++) B(-0.22 + i * 0.16, 1.12, sz + 0.145, 0.075, 0.18, 0.03, white);
    B(0.1, 1.05, cl / 2 - 0.02, 0.85, 0.24, 0.07, white);
    B(0.1, 1.05, cl / 2 + 0.025, 0.8, 0.19, 0.03, blue);
    B(0.32, 0.42, 0.6, 0.28, 0.09, 1.0, trim);
    B(0.45, 0.56, 0.6, 0.08, 0.3, 1.0, trim);
  }
  B(0.34, 0.33, -L / 2 + 0.5, 0.28, 0.3, 0.28, concD);
  m.origin(0, 0, 0, 0);
}
