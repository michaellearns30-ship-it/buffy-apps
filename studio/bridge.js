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
// Returns { cells: Set of "gx,gz", bridges: [{ owner, cells }] }.
export function bridgeLayout(world, tile) {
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
  if (!region.size) return { cells: new Set(), bridges: [] };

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
  return { cells: new Set(region.keys()), bridges };
}
