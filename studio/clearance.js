// Shared clearance rules for trees. A tree is a trunk plus a wide crown, so a
// tree must stay clear of the whole building footprint, not just its centre.
// The same rules run when a tree is placed, when a tile is generated and when a
// saved map is loaded, so no path can leave a tree inside a wall or roof.

import { ERA_BY_ID } from './art.js';

// Crown radius at scale 1, measured from the tree centre. These are a little
// wider than the drawn crown, so a leaf clump never touches a wall.
export const TREE_CLEAR = { round: 1.28, wide: 1.58, pine: 1.12, shrub: 0.82 };
export const TREE_GAP = 0.12;        // air between two crowns
export const BUILD_MARGIN = 0.55;    // air between a crown and a wall or eave
export const TREE_PROP_GAP = 0.2;    // air between a crown and a fence or prop

// Radius of the solid part of a small prop, at scale 1.
// Bushes may sit under a tree, so they are not a hard obstacle. Lamps, cars,
// benches, rocks and fences are.
export const PROP_CLEAR = {
  lamp: 0.35, bench: 0.8, rock: 0.6,
  car: 1.3, platform: 2.0, track: 1.0,
};

export function treeRadius(item) {
  const form = item.form || 'pine';
  const s = (item.scale || 1) * (item.season === 2 ? 0.82 : 1);
  return (TREE_CLEAR[form] || TREE_CLEAR.pine) * s;
}

// A fence is low: a crown may hang over it, but the trunk must not pass through
// it. This keeps trees in narrow front strips instead of pushing them away.
export function treeTrunkRadius(item) {
  const s = (item.scale || 1) * (item.season === 2 ? 0.82 : 1);
  return 0.18 * s;
}

// The widest style is Cartoon (width 1.28). Using it here means a tree stays
// clear even if the player later switches the house to Cartoon.
export function buildingFootprint(item) {
  const era = ERA_BY_ID[item.era] || ERA_BY_ID.modern;
  const w = 4.0 * era.w * 1.28;
  const d = 3.2 * era.d * 1.28;
  return { x: item.x, z: item.z, hw: w / 2, hd: d / 2, rot: item.rot || 0 };
}

// Distance from a point to an oriented rectangle. Zero means the point is
// inside the rectangle.
export function rectDistance(x, z, box, pad = 0) {
  const dx = x - box.x, dz = z - box.z;
  const c = Math.cos(-box.rot), s = Math.sin(-box.rot);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const qx = Math.max(Math.abs(lx) - box.hw - pad, 0);
  const qz = Math.max(Math.abs(lz) - box.hd - pad, 0);
  return Math.hypot(qx, qz);
}

export function treeHitsBuilding(tree, box) {
  return rectDistance(tree.x, tree.z, box, BUILD_MARGIN) < treeRadius(tree);
}

export function treeHitsTree(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z) < treeRadius(a) + treeRadius(b) + TREE_GAP;
}

export function propRadius(item) {
  return (PROP_CLEAR[item.kind] || 0.5) * (item.scale || 1);
}

export function treeHitsProp(tree, prop) {
  return Math.hypot(tree.x - prop.x, tree.z - prop.z) < treeRadius(tree) + propRadius(prop) + TREE_PROP_GAP;
}
