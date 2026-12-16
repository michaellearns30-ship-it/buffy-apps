// The world is a grid of tiles. A tile is a square of ground cells, walls and
// objects, and every tile has its own id, like "tile 4,-2". A tile is made the
// first time it is visited and then kept, so it always comes back the same.
// Tiles join edge to edge: no wall, no gap, no second island.

import { ERAS, ERA_BY_ID, packStyle, unpackStyle, normalizeStyleKey } from './art.js';
import { packWindows, unpackWindows } from './windows.js';
import { treeRadius, treeTrunkRadius, treeHitsBuilding, treeHitsTree, treeHitsProp, buildingFootprint, PROP_CLEAR } from './clearance.js';

export const N = 256;               // cells per tile side
export const WORLD = 64;            // tile side in units
export const CELL = WORLD / N;      // 0.25 units per cell
export const HALF = WORLD / 2;
export const TILE = WORLD;

export const SURF = { VOID: 0, GRASS: 1, CEMENT: 2, SIDEWALK: 3, DIRT: 4, WATER: 5, FLOWER: 6 };

// A season patch is one byte per ground cell: the low two bits hold the season
// (0 none, 1 autumn, 2 winter, 3 spring) and the top six bits hold how strong
// the patch is there (0 to 63). The strength is what makes the edge soft.
export const SEASON = { NONE: 0, AUTUMN: 1, WINTER: 2, SPRING: 3 };
export const SEASON_LABEL = { 1: 'Autumn', 2: 'Winter', 3: 'Spring' };
export function seasonId(v) { return v & 3; }
export function seasonAmt(v) { return (v >> 2) / 63; }

export const TOOLS = [
  { id: 'grass', label: 'Grass', ico: '❦' },
  { id: 'road', label: 'Road', ico: '▬' },
  { id: 'wall', label: 'Wall', ico: '▤' },
  { id: 'tree', label: 'Tree', ico: '▲' },
  { id: 'bush', label: 'Bush', ico: '✿' },
  { id: 'lamp', label: 'Lamp', ico: '☀' },
  { id: 'bench', label: 'Bench', ico: '▭' },
  { id: 'rock', label: 'Rock', ico: '⬟' },
  { id: 'water', label: 'Water', ico: '≈' },
  { id: 'season', label: 'Season', ico: '❄' },
  { id: 'build', label: 'Build', ico: '⌂' },
  { id: 'windows', label: 'Windows', ico: '▥' },
  { id: 'style', label: 'Style', ico: '◈' },
  { id: 'expand', label: 'Expand', ico: '⊞' },
  { id: 'erase', label: 'Erase', ico: '⌫' },
];

const ITEM_TOOLS = new Set(['tree', 'bush', 'lamp', 'bench', 'rock', 'build']);
export function isItemTool(t) { return ITEM_TOOLS.has(t); }

// run-length encode a byte grid: pairs of [value, count]
function rleOf(arr) {
  const out = [];
  let id = arr[0], len = 1;
  for (let i = 1; i < arr.length; i++) {
    if (arr[i] === id) len++;
    else { out.push([id, len]); id = arr[i]; len = 1; }
  }
  out.push([id, len]);
  return out;
}
function unrle(rle, len) {
  const arr = new Uint8Array(len);
  let p = 0;
  for (const [id, n] of rle) {
    for (let i = 0; i < n && p < len; i++) arr[p++] = id;
  }
  return arr;
}

// A small fixed random for tile generation: the same tile id always makes the
// same tile, on any phone, on any day.
function tileSeed(tx, tz) {
  let h = Math.imul(tx | 0, 374761393) + Math.imul(tz | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}
function rngFrom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- one tile -------------------------------------------------------------
export class Tile {
  constructor(world, tx, tz) {
    this.world = world;
    this.tx = tx;
    this.tz = tz;
    this.cells = new Uint8Array(N * N);
    this.season = new Uint8Array(N * N);
    this.walls = new Map();       // key -> { kind: 'wall'|'fence', axis: 0|1 }
    this.items = [];
    this.seedCount = 1;
    this.style = undefined;      // optional look for this tile; inherits the world default
    // baked corner light (pass 4): compact strings saved with the tile
    this.vlight = undefined;     // solid corner light, RLE base64
    this.vlightN = 0;            // number of solid corners the string holds
    this.glight = undefined;     // ground corner light, RLE base64
    this.dirty = true;
  }

  // The look a tile and its pieces use unless a piece sets its own.
  get styleKey() { return normalizeStyleKey(this.style || (this.world && this.world.defaultStyle) || 'chicago'); }
  itemStyleKey(it) { return normalizeStyleKey((it && it.style) || this.styleKey); }

  get key() { return this.tx + ',' + this.tz; }
  get label() { return 'tile ' + this.tx + ',' + this.tz; }
  get ox() { return this.tx * WORLD; }
  get oz() { return this.tz * WORLD; }

  index(cx, cz) { return cz * N + cx; }
  cell(cx, cz) {
    if (cx < 0 || cz < 0 || cx >= N || cz >= N) return 0;
    return this.cells[cz * N + cx];
  }
  // world point -> cell inside this tile
  toCell(x, z) { return [Math.floor((x - this.ox + HALF) / CELL), Math.floor((z - this.oz + HALF) / CELL)]; }
  // cell inside this tile -> world point at its centre
  cellCenter(cx, cz) { return [(cx + 0.5) * CELL - HALF + this.ox, (cz + 0.5) * CELL - HALF + this.oz]; }

  snapshot() {
    return {
      tx: this.tx, tz: this.tz,
      cells: this.cells.slice(),
      season: this.season.slice(),
      walls: Array.from(this.walls.entries()),
      items: this.items.slice(),
      seedCount: this.seedCount,
      style: this.style,
      vlight: this.vlight,
      vlightN: this.vlightN,
      glight: this.glight,
    };
  }
  restore(s) {
    this.cells = s.cells.slice();
    this.season = s.season ? s.season.slice() : new Uint8Array(N * N);
    this.walls = new Map(s.walls);
    this.items = s.items.slice();
    this.seedCount = s.seedCount || 1;
    this.style = s.style;
    this.vlight = s.vlight;
    this.vlightN = s.vlightN || 0;
    this.glight = s.glight;
    this.dirty = true;
  }

  // ---- painting ----------------------------------------------------------
  roadBlocked() {
    const set = new Set(this.walls.keys());
    for (const it of this.items) {
      const [bx, bz] = this.toCell(it.x, it.z);
      if (it.kind === 'build') {
        for (let dz = -7; dz <= 7; dz++) for (let dx = -7; dx <= 7; dx++) {
          const cx = bx + dx, cz = bz + dz;
          if (cx < 0 || cz < 0 || cx >= N || cz >= N) continue;
          const p = this.cellCenter(cx, cz);
          if (Math.hypot(p[0] - it.x, p[1] - it.z) < 1.6) set.add(cz * N + cx);
        }
      } else {
        set.add(bz * N + bx);
      }
    }
    return set;
  }

  paintDisc(x, z, radius, surf, onlyVoid, skipItems) {
    const [ccx, ccz] = this.toCell(x, z);
    const r = Math.max(0.5, radius / CELL);
    const r2 = r * r;
    const span = Math.ceil(r) + 1;
    const blocked = skipItems ? this.roadBlocked() : null;
    let touched = 0;
    for (let dz = -span; dz <= span; dz++) {
      for (let dx = -span; dx <= span; dx++) {
        const d2 = dx * dx + dz * dz;
        if (d2 > r2) continue;
        const cx = ccx + dx, cz = ccz + dz;
        if (cx < 0 || cz < 0 || cx >= N || cz >= N) continue;
        const i = cz * N + cx;
        if (blocked && blocked.has(i)) continue;
        if (onlyVoid && this.cells[i] !== SURF.VOID) continue;
        if (surf === SURF.GRASS && this.cells[i] === SURF.FLOWER) continue;
        if (this.cells[i] !== surf) { this.cells[i] = surf; touched++; }
      }
    }
    return touched > 0;
  }

  // Paint one season patch. The brush is soft: full strength in the middle,
  // fading to nothing at the rim. A new season only takes a cell where it is
  // stronger than what is there, so patches never wipe each other out.
  paintSeason(x, z, radius, id) {
    const [ccx, ccz] = this.toCell(x, z);
    const r = Math.max(0.5, radius / CELL);
    const r2 = r * r;
    const span = Math.ceil(r) + 1;
    let touched = 0;
    for (let dz = -span; dz <= span; dz++) {
      for (let dx = -span; dx <= span; dx++) {
        const d2 = dx * dx + dz * dz;
        if (d2 > r2) continue;
        const cx = ccx + dx, cz = ccz + dz;
        if (cx < 0 || cz < 0 || cx >= N || cz >= N) continue;
        const i = cz * N + cx;
        const surf = this.cells[i];
        if (surf !== SURF.GRASS && surf !== SURF.FLOWER && surf !== SURF.DIRT) continue;
        const t = Math.sqrt(d2) / r;
        const f = 1 - Math.min(1, Math.max(0, (t - 0.4) / 0.6));
        const amt = Math.round(f * 63);
        const prev = this.season[i];
        const pid = prev & 3, pamt = prev >> 2;
        let next;
        if (id === 0) {
          const na = Math.round(pamt * (1 - f));
          next = na <= 0 ? 0 : (na << 2) | pid;
        } else if (amt >= pamt) {
          next = (amt << 2) | id;
        } else {
          next = prev;
        }
        if (next !== prev) { this.season[i] = next; touched++; }
      }
    }
    return touched > 0;
  }

  eraseDisc(x, z, radius) {
    const [ccx, ccz] = this.toCell(x, z);
    const r = Math.max(0.6, radius / CELL);
    const r2 = r * r;
    const span = Math.ceil(r) + 1;
    let changed = false;
    for (let dz = -span; dz <= span; dz++) {
      for (let dx = -span; dx <= span; dx++) {
        if (dx * dx + dz * dz > r2) continue;
        const cx = ccx + dx, cz = ccz + dz;
        if (cx < 0 || cz < 0 || cx >= N || cz >= N) continue;
        const i = cz * N + cx;
        if (this.cells[i] !== SURF.GRASS && this.cells[i] !== SURF.VOID) { this.cells[i] = SURF.GRASS; changed = true; }
        if (this.season[i]) { this.season[i] = 0; changed = true; }
        if (this.walls.delete(i)) changed = true;
      }
    }
    const keep = [];
    for (const it of this.items) {
      if (Math.hypot(it.x - x, it.z - z) < radius) changed = true;
      else keep.push(it);
    }
    this.items = keep;
    return changed;
  }

  // walls are stored per ground cell; the axis is the main drag direction
  addWall(x, z, kind, axis) {
    const [cx, cz] = this.toCell(x, z);
    // a wall may reach the edge of a tile: the next tile carries it on
    if (cx < 0 || cz < 0 || cx >= N || cz >= N) return false;
    for (const it of this.items) {
      if (it.kind === 'build') {
        if (Math.hypot(it.x - x, it.z - z) < 1.6) return false;
      } else {
        const [ix, iz] = this.toCell(it.x, it.z);
        if (ix === cx && iz === cz) return false;
      }
    }
    const key = cz * N + cx;
    const prev = this.walls.get(key);
    if (prev && prev.kind === kind && prev.axis === axis) return false;
    this.walls.set(key, { kind, axis });
    return true;
  }

  // A tree fits when its whole crown stays clear of every building, fence,
  // prop and other tree in this tile. Used while a tile makes itself, before
  // the world around it exists.
  treeFitsLocal(x, z, form, scale, skip) {
    const tree = { kind: 'tree', x, z, form, scale, season: 0 };
    for (const it of this.items) {
      if (it === skip) continue;
      if (it.kind === 'build') {
        if (treeHitsBuilding(tree, buildingFootprint(it))) return false;
      } else if (it.kind === 'tree') {
        if (treeHitsTree(tree, it)) return false;
      } else if (PROP_CLEAR[it.kind] != null) {
        if (treeHitsProp(tree, it)) return false;
      }
    }
    const tr = treeTrunkRadius(tree);
    for (const [key] of this.walls) {
      const [wx, wz] = this.cellCenter(key % N, Math.floor(key / N));
      if (Math.hypot(wx - x, wz - z) < tr + 0.16) return false;
    }
    return true;
  }

  // Move one tree to the nearest clear patch of grass, flower or dirt in this
  // tile. Returns false when the tile has no room, so the caller can remove it.
  moveTreeLocal(tree) {
    const form = tree.form, scale = tree.scale;
    let best = null, bestScore = Infinity;
    for (let rad = 0.6; rad <= 12; rad += 0.4) {
      const steps = 16;
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const nx = tree.x + Math.cos(a) * rad, nz = tree.z + Math.sin(a) * rad;
        const [ncx, ncz] = this.toCell(nx, nz);
        if (ncx < 1 || ncz < 1 || ncx >= N - 1 || ncz >= N - 1) continue;
        const surf = this.cell(ncx, ncz);
        if (surf !== SURF.GRASS && surf !== SURF.FLOWER && surf !== SURF.DIRT) continue;
        if (!this.treeFitsLocal(nx, nz, form, scale, tree)) continue;
        // Prefer a spot on the same row as the old tree, so a row of trees
        // stays a row instead of bunching at the nearest gap.
        const score = Math.hypot(nx - tree.x, nz - tree.z) + Math.abs(nz - tree.z) * 1.2;
        if (score < bestScore) { bestScore = score; best = [nx, nz]; }
      }
    }
    if (!best) return false;
    tree.x = best[0]; tree.z = best[1];
    this.dirty = true;
    return true;
  }

  resolveTreeOverlaps() {
    let moved = 0, removed = 0;
    for (const tree of [...this.items]) {
      if (tree.kind !== 'tree') continue;
      if (this.treeFitsLocal(tree.x, tree.z, tree.form, tree.scale, tree)) continue;
      if (this.moveTreeLocal(tree)) moved++;
      else { this.items = this.items.filter((it) => it !== tree); removed++; }
    }
    if (moved || removed) this.dirty = true;
    return { moved, removed };
  }

  addItem(kind, x, z, extra) {
    const item = { kind, x, z, rot: extra && extra.rot ? extra.rot : 0, scale: extra && extra.scale ? extra.scale : 1, seed: this.seedCount++ };
    if (kind === 'tree') item.form = (extra && extra.form) || '';
    if (kind === 'build') {
      item.floors = extra.floors;
      item.era = extra.era;
      item.rot = 0;
      if (extra && Array.isArray(extra.win)) item.win = extra.win;
    }
    // Keep a new piece's own look only when it differs from its tile, so the
    // common case saves nothing extra.
    if (extra && extra.style) {
      const k = normalizeStyleKey(extra.style);
      if (k !== this.styleKey) item.style = k;
    }
    this.items.push(item);
    return item;
  }

  applyEra(eraId) {
    let n = 0;
    for (const it of this.items) {
      if (it.kind === 'build') { it.era = eraId; n++; }
    }
    return n;
  }

  // ---- content -----------------------------------------------------------
  hasContent() {
    if (this.walls.size || this.items.length) return true;
    for (let i = 0; i < this.season.length; i++) if (this.season[i]) return true;
    for (let i = 0; i < this.cells.length; i++) {
      const s = this.cells[i];
      if (s !== SURF.VOID && s !== SURF.GRASS) return true;
    }
    return false;
  }

  // A tile nobody has visited yet: grass, and a few things that make it worth
  // walking to. Everything stays well inside the tile, so no piece straddles
  // the edge and every tile joins its neighbours with no seam.
  generate() {
    const r = rngFrom(tileSeed(this.tx, this.tz) || 1);
    this.cells.fill(SURF.GRASS);
    const set = (x, z, s) => {
      const [cx, cz] = this.toCell(x, z);
      if (cx < 0 || cz < 0 || cx >= N || cz >= N) return;
      this.cells[cz * N + cx] = s;
    };
    // a pond in about half the tiles
    if (r() < 0.55) {
      const px = (r() - 0.5) * 22, pz = (r() - 0.5) * 22;
      const rx = 3 + r() * 4, rz = 2 + r() * 3;
      for (let cz = 0; cz < N; cz++) {
        for (let cx = 0; cx < N; cx++) {
          const [x, z] = this.cellCenter(cx, cz);
          if (Math.hypot((x - px) / rx, (z - pz) / rz) < 1) this.cells[cz * N + cx] = SURF.WATER;
        }
      }
    }
    // a dirt lane across about a third of the tiles
    if (r() < 0.35) {
      const along = r() < 0.5;
      const off = (r() - 0.5) * 20;
      for (let t = -26; t <= 26; t += CELL / 2) {
        for (let w = -1.4; w <= 1.4; w += CELL / 2) {
          if (along) set(t, off + w, SURF.DIRT);
          else set(off + w, t, SURF.DIRT);
        }
      }
    }
    // trees, bushes and rocks, kept 6 units from the edge
    const forms = ['round', 'wide', 'pine', 'shrub'];
    const trees = 2 + Math.floor(r() * 5);
    for (let i = 0; i < trees; i++) {
      const x = this.ox + (r() - 0.5) * 48, z = this.oz + (r() - 0.5) * 48;
      const [cx, cz] = this.toCell(x, z);
      if (this.cell(cx, cz) !== SURF.GRASS) continue;
      this.addItem('tree', x, z, { scale: 0.85 + r() * 0.3, form: forms[Math.floor(r() * 4)] });
    }
    const bushes = Math.floor(r() * 3);
    for (let i = 0; i < bushes; i++) {
      const x = this.ox + (r() - 0.5) * 48, z = this.oz + (r() - 0.5) * 48;
      const [cx, cz] = this.toCell(x, z);
      if (this.cell(cx, cz) !== SURF.GRASS) continue;
      this.addItem('bush', x, z, { scale: 1 });
    }
    if (r() < 0.5) {
      const x = this.ox + (r() - 0.5) * 44, z = this.oz + (r() - 0.5) * 44;
      const [cx, cz] = this.toCell(x, z);
      if (this.cell(cx, cz) === SURF.GRASS) this.addItem('rock', x, z, { scale: 1 });
    }
    // a small building in about a third of the tiles
    if (r() < 0.33) {
      const x = this.ox + (r() - 0.5) * 40, z = this.oz + (r() - 0.5) * 40;
      const [cx, cz] = this.toCell(x, z);
      if (this.cell(cx, cz) === SURF.GRASS) {
        const eras = ['medieval', 'modern', 'oldchina', 'modernchina', 'greek', 'japan', 'west', 'deco', 'cyber'];
        this.addItem('build', x, z, { floors: 1 + Math.floor(r() * 4), era: eras[Math.floor(r() * eras.length)] });
      }
    }
    // a few wildflowers
    for (let i = 0; i < 260; i++) {
      const x = (r() - 0.5) * 56, z = (r() - 0.5) * 56;
      const [cx, cz] = this.toCell(x, z);
      if (cx < 0 || cz < 0 || cx >= N || cz >= N) continue;
      const i2 = cz * N + cx;
      if (this.cells[i2] === SURF.GRASS && r() < 0.06) this.cells[i2] = SURF.FLOWER;
    }
    this.resolveTreeOverlaps();
    this.dirty = true;
  }

  // ---- worlds ------------------------------------------------------------
  smallIsland() {
    this.cells.fill(SURF.VOID);
    this.season.fill(0);
    this.walls.clear();
    this.items = [];
    this.seedCount = 1;
    for (let cz = 0; cz < N; cz++) {
      for (let cx = 0; cx < N; cx++) {
        const [x, z] = this.cellCenter(cx, cz);
        const d = Math.hypot(x / 5.2, z / 4.4);
        if (d < 1) this.cells[cz * N + cx] = SURF.GRASS;
      }
    }
    this.dirty = true;
  }

  sampleScene() {
    this.cells.fill(SURF.VOID);
    this.season.fill(0);
    this.walls.clear();
    this.items = [];
    this.seedCount = 1;
    const set = (x, z, s) => {
      const [cx, cz] = this.toCell(x, z);
      if (cx < 0 || cz < 0 || cx >= N || cz >= N) return;
      this.cells[cz * N + cx] = s;
    };
    // the island: a soft rectangle
    for (let cz = 0; cz < N; cz++) {
      for (let cx = 0; cx < N; cx++) {
        const [x, z] = this.cellCenter(cx, cz);
        const edge = Math.max(Math.abs(x) / 17, Math.abs(z) / 13);
        if (edge < 0.96) {
          const wobble = Math.sin(x * 0.35) * 0.02 + Math.cos(z * 0.42) * 0.02;
          if (edge < 0.94 + wobble) this.cells[cz * N + cx] = SURF.GRASS;
        }
      }
    }
    // streets
    for (let x = -16.5; x <= 16.5; x += CELL / 2) {
      for (let z = -3.2; z <= 3.2; z += CELL / 2) {
        set(x, z, Math.abs(z) < 2.0 ? SURF.CEMENT : SURF.SIDEWALK);
      }
    }
    // dirt lane at the east end
    for (let x = 10; x <= 18; x += CELL / 2) {
      for (let z = 2.2; z <= 9.5; z += CELL / 2) set(x, z, SURF.DIRT);
    }
    // pond
    for (let cz = 0; cz < N; cz++) {
      for (let cx = 0; cx < N; cx++) {
        const [x, z] = this.cellCenter(cx, cz);
        if (Math.hypot((x + 8.6) / 2.8, (z - 11.3) / 1.6) < 1) this.cells[cz * N + cx] = SURF.WATER;
      }
    }
    const eraList = ['medieval', 'modern', 'oldchina', 'modernchina', 'greek', 'japan', 'west', 'deco', 'cyber'];
    let k = 0;
    for (const x of [-12.5, -8.2, -3.9, 0.4, 4.7, 9.0, 13.1]) {
      this.addItem('build', x, -8.4, { floors: [3, 2, 4, 2, 3, 5, 2][k % 7], era: eraList[k % eraList.length] });
      k++;
    }
    k = 3;
    for (const x of [-13.2, -8.9, -4.6, 0.2, 4.9]) {
      this.addItem('build', x, 8.2, { floors: [2, 3, 2, 4, 2][k % 5], era: eraList[k % eraList.length] });
      k++;
    }
    for (let x = -15; x <= 6; x += 0.5) this.addWall(x, 6.6, 'fence', 0);
    for (let x = -15; x <= 6; x += 0.5) this.addWall(x, 10.2, 'fence', 0);
    for (let z = -2.6; z <= 2.6; z += 0.5) this.addWall(13.4, z, 'wall', 1);
    const forms = ['round', 'wide', 'pine', 'shrub'];
    let tf = 0;
    for (const x of [-15.2, -10.6, -6.2, -1.8, 2.6, 7.4, 11.9]) this.addItem('tree', x, 5.1, { scale: 1, form: forms[tf++ % 4] });
    for (const x of [-11.8, -6.8, -2.4, 3.0, 8.2]) this.addItem('tree', x, -5.4, { scale: 0.9, form: forms[tf++ % 4] });
    for (const x of [-9.5, -3.5, 2.5, 8.5]) this.addItem('lamp', x, 3.0, {});
    for (const x of [-7.5, -1.5, 4.5]) this.addItem('bench', x, -3.1, { rot: Math.PI });
    for (const [x, z] of [[-14.6, 9.6], [-4.2, 11.5], [1.4, 11.4], [6.2, 5.6]]) this.addItem('bush', x, z, { scale: 1 });
    for (const [x, z] of [[-9.9, 4.6], [5.6, 4.2], [-4.2, 11.8]]) this.addItem('rock', x, z, { scale: 1 });
    for (let i = 0; i < 900; i++) {
      const x = (Math.random() - 0.5) * 32;
      const z = (Math.random() - 0.5) * 24;
      const [cx, cz] = this.toCell(x, z);
      if (cx < 0 || cz < 0 || cx >= N || cz >= N) continue;
      const i2 = cz * N + cx;
      if (this.cells[i2] === SURF.GRASS && Math.random() < 0.06) this.cells[i2] = SURF.FLOWER;
    }
    this.resolveTreeOverlaps();
    this.dirty = true;
  }

  // ---- serialize ---------------------------------------------------------
  toJSON() {
    const out = {
      tx: this.tx,
      tz: this.tz,
      rle: rleOf(this.cells),
      season: rleOf(this.season),
      walls: Array.from(this.walls.entries()).map(([k, w]) => [k, w.kind === 'wall' ? 0 : 1, w.axis]),
      items: this.items.map((it) => {
        const o = {
          k: it.kind, x: +it.x.toFixed(2), z: +it.z.toFixed(2), r: +it.rot.toFixed(2),
          s: +it.scale.toFixed(2), f: it.floors || 0, e: it.era || '', t: it.form || '',
        };
        if (Array.isArray(it.win)) o.w = packWindows(it.win);
        if (it.style) o.l = packStyle(it.style);
        return o;
      }),
    };
    if (this.style) out.s = packStyle(this.style);
    if (this.vlight) { out.vl = this.vlight; out.vn = this.vlightN || 0; }
    if (this.glight) out.gl = this.glight;
    return out;
  }

  loadJSON(data) {
    if (!Array.isArray(data.rle)) throw new Error('Not a Studio tile');
    this.cells = unrle(data.rle, N * N);
    this.season = Array.isArray(data.season) ? unrle(data.season, N * N) : new Uint8Array(N * N);
    this.walls = new Map((data.walls || []).map(([k, kind, axis]) => [k, { kind: kind === 0 ? 'wall' : 'fence', axis }]));
    this.style = data.s != null ? unpackStyle(data.s) : undefined;
    this.vlight = typeof data.vl === 'string' ? data.vl : undefined;
    this.vlightN = data.vn | 0;
    this.glight = typeof data.gl === 'string' ? data.gl : undefined;
    this.items = (data.items || []).map((it) => {
      const item = {
        kind: it.k, x: it.x, z: it.z, rot: it.r || 0, scale: it.s || 1, seed: this.seedCount++,
        floors: it.f || 0, era: it.e || ERAS[0].id, form: it.t || '',
      };
      if (it.l != null) item.style = unpackStyle(it.l);
      const win = unpackWindows(it.w);
      if (win !== undefined) item.win = win;
      return item;
    });
    this.dirty = true;
  }
}

// ---- the set of tiles -----------------------------------------------------
export class World {
  constructor() {
    this.tiles = new Map();       // "tx,tz" -> Tile
    this.undoStack = [];
    this.redoStack = [];
    this.pending = null;
    this.bridgeEpoch = 0;         // bump on an edit to drop cached bridge layouts
    this.defaultStyle = 'chicago'; // look for new tiles and pieces
  }

  // ---- looks (styles) ----------------------------------------------------
  // Convert every tile and piece to one look and make it the new default.
  convertAllStyle(key) {
    const k = normalizeStyleKey(key);
    this.defaultStyle = k;
    for (const t of this.tiles.values()) {
      t.style = undefined;
      t.items = t.items.map((it) => {
        if (!it.style) return it;
        const n = { ...it };
        delete n.style;
        return n;
      });
      t.dirty = true;
    }
    return this.tiles.size;
  }

  // Freeze every tile that exists now on its current look, then make the new
  // look the default for pieces and tiles made from now on.
  keepOldAndSetDefault(key) {
    const k = normalizeStyleKey(key);
    const old = normalizeStyleKey(this.defaultStyle || 'chicago');
    for (const t of this.tiles.values()) {
      if (!t.style) t.style = old;
      t.dirty = true;
    }
    this.defaultStyle = k;
  }

  // Give one piece its own look. If it matches the tile, the override is
  // dropped, so the save stays small.
  setItemStyle(item, key) {
    const tile = this.tileAt(item.x, item.z);
    const idx = tile.items.indexOf(item);
    if (idx < 0) return null;
    const k = normalizeStyleKey(key);
    const next = { ...item };
    if (k === tile.styleKey) delete next.style;
    else next.style = k;
    tile.items[idx] = next;
    tile.dirty = true;
    return next;
  }

  clearItemStyle(item) {
    return this.setItemStyle(item, this.tileAt(item.x, item.z).styleKey);
  }

  key(tx, tz) { return tx + ',' + tz; }

  // get a tile, making it (and its own things) the first time it is asked for
  tile(tx, tz) {
    const k = this.key(tx, tz);
    let t = this.tiles.get(k);
    if (!t) {
      t = new Tile(this, tx, tz);
      t.generate();
      this.tiles.set(k, t);
    }
    return t;
  }
  has(tx, tz) { return this.tiles.has(this.key(tx, tz)); }
  tileAt(x, z) { return this.tile(Math.floor((x + HALF) / WORLD), Math.floor((z + HALF) / WORLD)); }
  tileOf(x, z) { return [Math.floor((x + HALF) / WORLD), Math.floor((z + HALF) / WORLD)]; }

  // Tiles that are already in memory, without making new ones. Used when a
  // saved map is cleaned up, so loading a map never grows the map.
  loadedNear(x, z, r) {
    const out = [];
    const [x0, z0] = this.tileOf(x - r, z - r);
    const [x1, z1] = this.tileOf(x + r, z + r);
    for (let tz = z0; tz <= z1; tz++) for (let tx = x0; tx <= x1; tx++) {
      const t = this.tiles.get(this.key(tx, tz));
      if (t) out.push(t);
    }
    return out;
  }

  // the tiles that must stay loaded around a point: a 3 by 3 block, so the
  // screen never shows a gap and a tile arrives long before it is seen
  loadedKeys(x, z, r) {
    const [tx, tz] = this.tileOf(x, z);
    const rad = r === undefined ? 1 : Math.max(0, Math.min(2, r));
    const keys = [];
    for (let dz = -rad; dz <= rad; dz++) for (let dx = -rad; dx <= rad; dx++) keys.push(this.key(tx + dx, tz + dz));
    return keys;
  }

  // ---- reading across tiles ----------------------------------------------
  cell(x, z) {
    const [cx, cz] = this.tileAt(x, z).toCell(x, z);
    return this.tileAt(x, z).cell(cx, cz);
  }
  seasonAt(x, z) {
    const t = this.tileAt(x, z);
    const [cx, cz] = t.toCell(x, z);
    if (cx < 0 || cz < 0 || cx >= N || cz >= N) return 0;
    return t.season[cz * N + cx];
  }
  wallsAt(x, z) {
    const t = this.tileAt(x, z);
    const [cx, cz] = t.toCell(x, z);
    return t.walls.get(cz * N + cx) || null;
  }
  get items() {
    const out = [];
    for (const t of this.tiles.values()) for (const it of t.items) out.push(it);
    return out;
  }

  // ---- undo: one step per stroke, and only the tiles the stroke touched ---
  beginStroke() { this.pending = new Map(); }
  // `snap` is the tile as it was BEFORE the change; take it first so undo
  // puts back the tile as it was, not as it was after the first brush mark
  mark(tile, snap) {
    tile.dirty = true;
    this.bridgeEpoch = (this.bridgeEpoch || 0) + 1;
    // an edit can change the shadow or light on this tile and its neighbours
    if (this.onEdit) this.onEdit(tile);
    if (!this.pending) return;
    if (!this.pending.has(tile.key)) this.pending.set(tile.key, { tx: tile.tx, tz: tile.tz, snap: snap || tile.snapshot() });
  }
  snapOf(tile) {
    return this.pending && !this.pending.has(tile.key) ? tile.snapshot() : null;
  }
  endStroke() {
    if (this.pending && this.pending.size) {
      this.undoStack.push(this.pending);
      if (this.undoStack.length > 24) this.undoStack.shift();
      this.redoStack.length = 0;
    }
    this.pending = null;
  }
  undo() {
    if (!this.undoStack.length) return false;
    const step = this.undoStack.pop();
    const redo = new Map();
    for (const [k, rec] of step) {
      const t = this.tile(rec.tx, rec.tz);
      redo.set(k, { tx: t.tx, tz: t.tz, snap: t.snapshot() });
      t.restore(rec.snap);
      if (this.onEdit) this.onEdit(t);
    }
    this.redoStack.push(redo);
    return true;
  }
  redo() {
    if (!this.redoStack.length) return false;
    const step = this.redoStack.pop();
    const undo = new Map();
    for (const [k, rec] of step) {
      const t = this.tile(rec.tx, rec.tz);
      undo.set(k, { tx: t.tx, tz: t.tz, snap: t.snapshot() });
      t.restore(rec.snap);
      if (this.onEdit) this.onEdit(t);
    }
    this.undoStack.push(undo);
    return true;
  }

  // ---- writing across tiles ----------------------------------------------
  // every tile the brush can reach gets the same stamp; each one clips it to
  // its own square, so a stroke over an edge paints both tiles
  near(x, z, r) {
    const out = [];
    const [x0, z0] = this.tileOf(x - r, z - r);
    const [x1, z1] = this.tileOf(x + r, z + r);
    for (let tz = z0; tz <= z1; tz++) for (let tx = x0; tx <= x1; tx++) out.push(this.tile(tx, tz));
    return out;
  }

  paintDisc(x, z, radius, surf, onlyVoid, skipItems) {
    let changed = false;
    for (const t of this.near(x, z, radius)) {
      const snap = this.snapOf(t);
      if (t.paintDisc(x, z, radius, surf, onlyVoid, skipItems)) { this.mark(t, snap); changed = true; }
    }
    return changed;
  }
  paintSeason(x, z, radius, id) {
    let changed = false;
    for (const t of this.near(x, z, radius)) {
      const snap = this.snapOf(t);
      if (t.paintSeason(x, z, radius, id)) { this.mark(t, snap); changed = true; }
    }
    return changed;
  }
  paintSeasonLine(x0, z0, x1, z1, radius, id) {
    const dist = Math.hypot(x1 - x0, z1 - z0);
    const steps = Math.max(1, Math.ceil(dist / (CELL * 1.2)));
    let changed = false;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      if (this.paintSeason(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, radius, id)) changed = true;
    }
    return changed;
  }
  paintLine(x0, z0, x1, z1, radius, surf, onlyVoid) {
    const dist = Math.hypot(x1 - x0, z1 - z0);
    const steps = Math.max(1, Math.ceil(dist / (CELL * 1.2)));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      this.paintDisc(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, radius, surf, onlyVoid);
    }
  }
  eraseDisc(x, z, radius) {
    let changed = false;
    for (const t of this.near(x, z, radius)) {
      const snap = this.snapOf(t);
      if (t.eraseDisc(x, z, radius)) { this.mark(t, snap); changed = true; }
    }
    return changed;
  }
  addWall(x, z, kind, axis) {
    const t = this.tileAt(x, z);
    const snap = this.snapOf(t);
    if (t.addWall(x, z, kind, axis)) { this.mark(t, snap); return true; }
    return false;
  }
  // width = number of wall cells across the strip (1 to 6); the band is centred
  // on the drag line, so width 1 is the same single row as before
  wallLine(x0, z0, x1, z1, kind, width) {
    const axis = Math.abs(x1 - x0) >= Math.abs(z1 - z0) ? 0 : 1;
    const dist = Math.hypot(x1 - x0, z1 - z0);
    const steps = Math.max(1, Math.ceil(dist / (CELL * 1.4)));
    const w = Math.max(1, Math.min(6, Math.round(width || 1)));
    let changed = false;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
      for (let k = 0; k < w; k++) {
        const off = (k - (w - 1) / 2) * CELL;
        const px = axis === 0 ? x : x + off;
        const pz = axis === 0 ? z + off : z;
        if (this.addWall(px, pz, kind, axis)) changed = true;
      }
    }
    return changed;
  }
  // A tree fits when its whole crown stays clear of every loaded building,
  // fence, prop and other tree. `loadedOnly` avoids making new tiles while a
  // saved map is cleaned up.
  treeFits(x, z, form, scale, opts = {}) {
    const tree = { kind: 'tree', x, z, form, scale, season: opts.season || 0 };
    const r = treeRadius(tree);
    const tiles = opts.loadedOnly ? this.loadedNear(x, z, r + 1.5) : this.near(x, z, r + 1.5);
    for (const t of tiles) {
      for (const it of t.items) {
        if (it === opts.skip) continue;
        if (it.kind === 'build') {
          if (treeHitsBuilding(tree, buildingFootprint(it))) return false;
        } else if (it.kind === 'tree') {
          if (treeHitsTree(tree, it)) return false;
        } else if (PROP_CLEAR[it.kind] != null) {
          if (treeHitsProp(tree, it)) return false;
        }
      }
      const tr = treeTrunkRadius(tree);
      for (const [key] of t.walls) {
        const [wx, wz] = t.cellCenter(key % N, Math.floor(key / N));
        if (Math.hypot(wx - x, wz - z) < tr + 0.16) return false;
      }
    }
    return true;
  }

  // Move one tree to the nearest clear patch of grass, flower or dirt in its
  // own tile. Returns false when there is no room, so the caller can remove it.
  moveTreeWorld(tree, tile) {
    const form = tree.form, scale = tree.scale;
    let best = null, bestScore = Infinity;
    for (let rad = 0.6; rad <= 12; rad += 0.4) {
      const steps = 16;
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const nx = tree.x + Math.cos(a) * rad, nz = tree.z + Math.sin(a) * rad;
        const [ncx, ncz] = tile.toCell(nx, nz);
        if (ncx < 1 || ncz < 1 || ncx >= N - 1 || ncz >= N - 1) continue;
        const surf = tile.cell(ncx, ncz);
        if (surf !== SURF.GRASS && surf !== SURF.FLOWER && surf !== SURF.DIRT) continue;
        if (!this.treeFits(nx, nz, form, scale, { skip: tree, loadedOnly: true })) continue;
        // Keep the tree on its old row where possible. A row of street trees
        // then moves back into the yards as a row, not into one corner.
        const score = Math.hypot(nx - tree.x, nz - tree.z) + Math.abs(nz - tree.z) * 1.2;
        if (score < bestScore) { bestScore = score; best = [nx, nz]; }
      }
    }
    if (!best) return false;
    tree.x = best[0]; tree.z = best[1];
    tile.dirty = true;
    return true;
  }

  // A new building pushes every tree out of its footprint and eaves. Trees move
  // to the nearest clear yard spot; only a tree with no room at all is removed.
  relocateTreesNear(building) {
    const box = buildingFootprint(building);
    const reach = Math.hypot(box.hw, box.hd) + 3;
    let moved = 0, removed = 0;
    for (const t of this.near(building.x, building.z, reach)) {
      for (const tree of [...t.items]) {
        if (tree.kind !== 'tree' || !treeHitsBuilding(tree, box)) continue;
        const snap = t.snapshot();
        if (this.moveTreeWorld(tree, t)) moved++;
        else { t.items = t.items.filter((it) => it !== tree); removed++; }
        this.mark(t, snap);
      }
    }
    return { moved, removed };
  }

  // Clean every loaded tile after a map load or a generated tile. This is what
  // keeps Beverly full: trees move to nearby yards and strips, not vanish.
  resolveTreeOverlaps() {
    let moved = 0, removed = 0;
    for (const t of this.tiles.values()) {
      for (const tree of [...t.items]) {
        if (tree.kind !== 'tree') continue;
        if (this.treeFits(tree.x, tree.z, tree.form, tree.scale, { skip: tree, loadedOnly: true })) continue;
        if (this.moveTreeWorld(tree, t)) moved++;
        else { t.items = t.items.filter((it) => it !== tree); removed++; t.dirty = true; }
      }
    }
    return { moved, removed };
  }

  addItem(kind, x, z, extra) {
    const t = this.tileAt(x, z);
    const snap = this.snapOf(t);
    const item = t.addItem(kind, x, z, extra);
    this.mark(t, snap);
    return item;
  }
  applyEra(eraId) {
    let n = 0;
    for (const t of this.tiles.values()) {
      const snap = this.snapOf(t);
      const c = t.applyEra(eraId);
      if (c) { this.mark(t, snap); n += c; }
    }
    return n;
  }

  // ---- worlds ------------------------------------------------------------
  clearAll() {
    this.tiles.clear();
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.bridgeEpoch = (this.bridgeEpoch || 0) + 1;
    const t = new Tile(this, 0, 0);
    this.tiles.set(t.key, t);
  }
  smallIsland() {
    this.clearAll();
    this.tile(0, 0).smallIsland();
  }
  sampleScene() {
    this.clearAll();
    this.tile(0, 0).sampleScene();
  }

  // ---- serialize ---------------------------------------------------------
  // one file holds every tile that has anything in it; a tile with nothing but
  // grass is not saved, because it makes itself again the same way
  toJSON() {
    const tiles = [];
    for (const t of this.tiles.values()) {
      if (!t.hasContent()) continue;
      tiles.push(t.toJSON());
    }
    const out = { v: 2, tile: WORLD, size: N, tiles };
    // Omit the default Chicago style, so an unedited old map saves exactly as
    // it did before and new saves stay small.
    const def = normalizeStyleKey(this.defaultStyle || 'chicago');
    if (def !== 'chicago') out.s = packStyle(def);
    return out;
  }

  loadJSON(data) {
    if (!data) throw new Error('Not a Studio world');
    this.tiles.clear();
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.bridgeEpoch = (this.bridgeEpoch || 0) + 1;
    this.defaultStyle = data.s != null ? unpackStyle(data.s) : 'chicago';
    if (Array.isArray(data.tiles)) {
      for (const td of data.tiles) {
        const t = new Tile(this, td.tx | 0, td.tz | 0);
        t.loadJSON(td);
        this.tiles.set(t.key, t);
      }
    } else if (data.size === N && Array.isArray(data.rle)) {
      // a save from before tiles: it is tile 0,0
      const t = new Tile(this, 0, 0);
      t.loadJSON(data);
      this.tiles.set(t.key, t);
    } else {
      throw new Error('Not a Studio world');
    }
    if (!this.tiles.size) this.tile(0, 0);
    else this.resolveTreeOverlaps();
  }
}

export function eraOf(item) {
  return ERA_BY_ID[item.era] || ERA_BY_ID.modern;
}
