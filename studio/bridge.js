// Bridge layout for wall strips that cross water (or a road, for a wide wall).
//
// A wall is stored as one cell per ground cell, with the axis of the stroke.
// A bridge is not stored: it is worked out from those cells when a tile is
// built. The cells over the water, plus the cells that fill a skipped step,
// become one span. The span is drawn once, by the tile that owns its first
// cell, so a bridge that crosses a tile edge still joins up.
import { N, CELL, HALF, SURF } from './world.js';

const K = (gx, gz) => gx + ',' + gz;
const wx = (gx) => (gx + 0.5) * CELL - HALF;
const wz = (gz) => (gz + 0.5) * CELL - HALF;

// The deck top in shapes.js. Walk mode reads this height from the same cells.
export const BRIDGE_TOP = 0.46;
const OVER = 0.125;
const RAIL_PAD = 0.045;

function openGround(s) {
  return s === SURF.WATER || s === SURF.CEMENT || s === SURF.SIDEWALK || s === SURF.DIRT;
}

// All wall cells in the 3 by 3 tiles around this one, in global cell numbers.
function wallCells(world, tile) {
  const all = new Map();
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const nt = world.tiles.get((tile.tx + dx) + ',' + (tile.tz + dz));
    if (!nt || !nt.walls.size) continue;
    for (const [key, w] of nt.walls) {
      if (w.kind !== 'wall') continue;
      const gx = nt.tx * N + (key % N);
      const gz = nt.tz * N + Math.floor(key / N);
      all.set(K(gx, gz), {
        gx, gz, axis: w.axis,
        surf: world.cell(wx(gx), wz(gz)),
        tx: nt.tx, tz: nt.tz,
      });
    }
  }
  return all;
}

// How many wall cells sit across the strip at this cell.
function crossWidth(all, c) {
  let n = 1;
  for (const dir of [-1, 1]) {
    for (let d = 1; d < 8; d++) {
      const q = all.get(K(c.gx + (c.axis === 0 ? 0 : dir * d), c.gz + (c.axis === 0 ? dir * d : 0)));
      if (!q || q.axis !== c.axis) break;
      n++;
    }
  }
  return n;
}

// Work out every bridge in the 3 by 3 tiles around `tile`.
// Returns { cells, bridges, landings, rails }. The layout is cached on the
// tile until a wall edit bumps world.bridgeEpoch, so walk mode pays only for
// a lookup after the first frame.
export function bridgeLayout(world, tile) {
  const epoch = world.bridgeEpoch || 0;
  if (tile._bridge && tile._bridge.epoch === epoch) return tile._bridge.layout;
  const layout = computeBridgeLayout(world, tile);
  tile._bridge = { epoch, layout };
  return layout;
}

function computeBridgeLayout(world, tile) {
  const all = wallCells(world, tile);
  const region = new Map();
  const add = (c) => {
    const k = K(c.gx, c.gz);
    if (!region.has(k)) region.set(k, { ...c });
  };

  // A cell over water is a bridge cell. A wide wall over a road or path is
  // still a bridge, as it was before. A single wall over a road stays a wall.
  for (const c of all.values()) {
    if (c.surf === SURF.WATER || (openGround(c.surf) && crossWidth(all, c) >= 2)) add(c);
  }
  if (!region.size) return { cells: new Set(), bridges: [], decks: [], landings: [], rails: [] };

  // Fill one skipped cell between two bridge cells on the same row or column.
  let changed = true;
  while (changed) {
    changed = false;
    const list = [...region.values()];
    for (const a of list) {
      for (const b of list) {
        if (a === b) continue;
        if (a.gz === b.gz && Math.abs(a.gx - b.gx) === 2) {
          const gx = (a.gx + b.gx) / 2;
          if (!region.has(K(gx, a.gz))) {
            add({ gx, gz: a.gz, axis: a.axis, surf: 0, tx: a.tx, tz: a.tz });
            changed = true;
          }
        }
        if (a.gx === b.gx && Math.abs(a.gz - b.gz) === 2) {
          const gz = (a.gz + b.gz) / 2;
          if (!region.has(K(a.gx, gz))) {
            add({ gx: a.gx, gz, axis: a.axis, surf: 0, tx: a.tx, tz: a.tz });
            changed = true;
          }
        }
      }
    }
  }

  // A diagonal step touches only at a corner. Add one cell to make the deck
  // continuous. Each pair is handled once, so a bend does not fill a block.
  const done = new Set();
  changed = true;
  while (changed) {
    changed = false;
    const list = [...region.values()];
    for (const a of list) {
      for (const b of list) {
        if (a === b) continue;
        const dx = b.gx - a.gx, dz = b.gz - a.gz;
        if (Math.abs(dx) !== 1 || Math.abs(dz) !== 1) continue;
        const pk = [a.gx, a.gz, b.gx, b.gz].sort((x, y) => x - y).join(',');
        if (done.has(pk)) continue;
        done.add(pk);
        const c = a.axis === 0
          ? { gx: a.gx + dx, gz: a.gz, axis: a.axis, surf: 0, tx: a.tx, tz: a.tz }
          : { gx: a.gx, gz: a.gz + dz, axis: a.axis, surf: 0, tx: a.tx, tz: a.tz };
        if (!region.has(K(c.gx, c.gz))) {
          add(c);
          changed = true;
        }
      }
    }
  }

  // A bend can leave a two-cell step between the two strokes. Join the two
  // strokes with an L of cells, so the deck turns the corner without a gap.
  const joins = new Set();
  const list = [...region.values()];
  for (const a of list) {
    for (const b of list) {
      if (a === b || a.axis === b.axis) continue;
      const dx = b.gx - a.gx, dz = b.gz - a.gz;
      if (Math.max(Math.abs(dx), Math.abs(dz)) > 2) continue;
      if (Math.abs(dx) <= 1 && Math.abs(dz) <= 1) continue;
      const pk = [a.gx, a.gz, b.gx, b.gz].sort((x, y) => x - y).join(',');
      if (joins.has(pk)) continue;
      joins.add(pk);
      const sx = Math.sign(dx), sz = Math.sign(dz);
      // first leg runs along a's axis, second leg along b's axis
      if (sx) {
        for (let x = a.gx + sx; x !== b.gx; x += sx) {
          add({ gx: x, gz: a.gz, axis: a.axis, surf: 0, tx: a.tx, tz: a.tz });
        }
      }
      if (sz) {
        for (let z = a.gz + sz; z !== b.gz + sz; z += sz) {
          add({ gx: b.gx, gz: z, axis: b.axis, surf: 0, tx: a.tx, tz: a.tz });
        }
      }
    }
  }

  // Split the cells into joined spans. A bridge that crosses a tile edge is
  // one span, owned by the tile of its lowest cell.
  const seen = new Set();
  const bridges = [];
  for (const start of region.values()) {
    const sk = K(start.gx, start.gz);
    if (seen.has(sk)) continue;
    const cells = [];
    const queue = [start];
    seen.add(sk);
    let owner = start;
    for (let i = 0; i < queue.length; i++) {
      const c = queue[i];
      cells.push(c);
      if (c.gz < owner.gz || (c.gz === owner.gz && c.gx < owner.gx)) owner = c;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const q = region.get(K(c.gx + dx, c.gz + dz));
        if (!q) continue;
        const qk = K(q.gx, q.gz);
        if (seen.has(qk)) continue;
        seen.add(qk);
        queue.push(q);
      }
    }
    bridges.push({ owner: owner.tx + ',' + owner.tz, cells });
  }

  // The same edges addBridge draws: open sides are rails, true ends are bank
  // landings. Walk mode uses these rectangles for height and rail blocking.
  const decks = [];
  const landings = [];
  const rails = [];
  const has = (gx, gz) => region.has(K(gx, gz));
  for (const c of region.values()) {
    const x = wx(c.gx), z = wz(c.gz);
    const x0 = x - CELL / 2, x1 = x + CELL / 2, z0 = z - CELL / 2, z1 = z + CELL / 2;
    const left = !has(c.gx - 1, c.gz), right = !has(c.gx + 1, c.gz);
    const front = !has(c.gx, c.gz - 1), back = !has(c.gx, c.gz + 1);
    const ex0 = x0 - (left ? OVER : 0), ex1 = x1 + (right ? OVER : 0);
    const ez0 = z0 - (front ? OVER : 0), ez1 = z1 + (back ? OVER : 0);
    decks.push({ x0: ex0, x1: ex1, z0: ez0, z1: ez1 });
    const otherAxis = (dx, dz) => {
      const q = region.get(K(c.gx + dx, c.gz + dz));
      return !!q && q.axis !== c.axis;
    };
    const bend = otherAxis(1, 0) || otherAxis(-1, 0) || otherAxis(0, 1) || otherAxis(0, -1)
      || otherAxis(1, 1) || otherAxis(1, -1) || otherAxis(-1, 1) || otherAxis(-1, -1);
    const side = (edge, alongX, dir) => {
      const end = alongX ? (c.axis === 0) : (c.axis === 1);
      if (end && !bend) {
        // bank landing slab: 0.22 long and 0.35 wide, starting at the deck edge
        if (alongX) {
          const ox = edge + dir * 0.22;
          landings.push({ x0: Math.min(edge, ox), x1: Math.max(edge, ox), z0: z - 0.175, z1: z + 0.175 });
        } else {
          const oz = edge + dir * 0.22;
          landings.push({ x0: x - 0.175, x1: x + 0.175, z0: Math.min(edge, oz), z1: Math.max(edge, oz) });
        }
        return;
      }
      if (alongX) {
        rails.push({ x0: edge - RAIL_PAD, x1: edge + RAIL_PAD, z0: ez0, z1: ez1 });
      } else {
        rails.push({ x0: ex0, x1: ex1, z0: edge - RAIL_PAD, z1: edge + RAIL_PAD });
      }
    };
    if (left) side(ex0, true, -1);
    if (right) side(ex1, true, 1);
    if (front) side(ez0, false, -1);
    if (back) side(ez1, false, 1);
  }
  return { cells: new Set(region.keys()), bridges, decks, landings, rails };
}

// Height of the walkable surface at a point: the deck or a bank landing.
// Everywhere else is the flat ground at 0. Cheap: one cell test and a few
// cached rectangles.
export function bridgeGround(world, x, z) {
  const tile = world.tileAt(x, z);
  const layout = bridgeLayout(world, tile);
  const inside = (r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
  for (const r of layout.decks) if (inside(r)) return BRIDGE_TOP;
  for (const r of layout.landings) if (inside(r)) return BRIDGE_TOP;
  return 0;
}

function segRect(x0, z0, x1, z1, rx0, rz0, rx1, rz1) {
  const dx = x1 - x0, dz = z1 - z0;
  let tmin = 0, tmax = 1;
  const slab = (p, d, min, max) => {
    if (Math.abs(d) < 1e-9) return p >= min && p <= max;
    let a = (min - p) / d, b = (max - p) / d;
    if (a > b) { const t = a; a = b; b = t; }
    tmin = Math.max(tmin, a);
    tmax = Math.min(tmax, b);
    return tmin <= tmax;
  };
  return slab(x0, dx, rx0, rx1) && slab(z0, dz, rz0, rz1);
}

// True when a step would cross a bridge rail. Rails are short cached
// rectangles, so this stays cheap and never needs a physics pass.
export function bridgeBlocked(world, x0, z0, x1, z1) {
  if (x0 === x1 && z0 === z1) return false;
  const a = bridgeLayout(world, world.tileAt(x0, z0));
  const b = bridgeLayout(world, world.tileAt(x1, z1));
  const layouts = a === b ? [a] : [a, b];
  for (const layout of layouts) {
    for (const r of layout.rails) {
      if (segRect(x0, z0, x1, z1, r.x0, r.z0, r.x1, r.z1)) return true;
    }
  }
  return false;
}
