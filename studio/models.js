// Player body models for Walk mode.
// 1. buildPlaceholder(): a simple code-built grey mannequin. One skinned mesh,
//    built 1.7 design units tall, 1.56 wide with arms out (T-pose), feet at
//    y = 0, facing +Z. The Player scales it to PLAYER_HEIGHT.
// 2. fitModelToHeight(): scales a loaded body to PLAYER_HEIGHT and puts its
//    feet on the ground, whatever size the file uses.
// 3. loadGLB(url): a small GLB reader for Mike's mannequin: one skinned mesh,
//    skeleton and animation clips (Walking / Running). It returns null when the
//    file is missing or cannot be read, so the studio keeps the grey body.
import * as THREE from './vendor/three.module.js';

// Studio scale: 1 unit = 2 m (same scale as scripts/beverly-map.mjs).
// An adult 1.75 m tall is 0.875 units. Studio doors are 1.12 to 1.33 units
// tall (2.2 to 2.7 m), so the person's head is always below the door top.
export const PLAYER_HEIGHT = 0.875;
// Height of the grey placeholder as built below, before scaling.
export const PLACEHOLDER_HEIGHT = 1.7;

// ---- code-built placeholder body -----------------------------------------
// Bone order must match the skin index used for each box below.
const BONE = { hips: 0, spine: 1, head: 2, armL: 3, armR: 4, legL: 5, legR: 6 };
export const HIPS_Y = 0.92;
export const LEG_LEN = 0.86;

function boxPart(out, w, h, d, cx, cy, cz, bone) {
  const g = new THREE.BoxGeometry(w, h, d);
  const p = g.attributes.position, n = g.attributes.normal, idx = g.index;
  const base = out.pos.length / 3;
  for (let i = 0; i < p.count; i++) {
    out.pos.push(p.getX(i) + cx, p.getY(i) + cy, p.getZ(i) + cz);
    out.nor.push(n.getX(i), n.getY(i), n.getZ(i));
    out.si.push(bone, 0, 0, 0);
    out.sw.push(1, 0, 0, 0);
  }
  for (let i = 0; i < idx.count; i++) out.idx.push(base + idx.getX(i));
  g.dispose();
}

export function buildPlaceholder() {
  const out = { pos: [], nor: [], si: [], sw: [], idx: [] };
  // legs: pivot at the hip (y 0.86), bottom at the ground (y 0)
  boxPart(out, 0.16, 0.86, 0.18, 0.11, 0.43, 0, BONE.legL);
  boxPart(out, 0.16, 0.86, 0.18, -0.11, 0.43, 0, BONE.legR);
  // pelvis and torso
  boxPart(out, 0.34, 0.18, 0.20, 0, 0.95, 0, BONE.hips);
  boxPart(out, 0.40, 0.46, 0.22, 0, 1.27, 0, BONE.spine);
  // neck and head: top of head at y = 1.70
  boxPart(out, 0.10, 0.08, 0.10, 0, 1.50, 0, BONE.head);
  boxPart(out, 0.26, 0.26, 0.27, 0, 1.57, 0, BONE.head);
  // arms out: shoulder pivot at x = +-0.20, hands at x = +-0.78 (1.56 wide)
  boxPart(out, 0.58, 0.13, 0.15, 0.49, 1.42, 0, BONE.armL);
  boxPart(out, 0.58, 0.13, 0.15, -0.49, 1.42, 0, BONE.armR);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(out.nor, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(out.si, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(out.sw, 4));
  geo.setIndex(out.idx);

  const mk = (name, x, y, z) => { const b = new THREE.Bone(); b.name = name; b.position.set(x, y, z); return b; };
  const hips = mk('hips', 0, HIPS_Y, 0);
  const spine = mk('spine', 0, 1.04 - HIPS_Y, 0);
  const head = mk('head', 0, 1.44 - 1.04, 0);
  const armL = mk('armL', 0.20, 1.42 - 1.04, 0);
  const armR = mk('armR', -0.20, 1.42 - 1.04, 0);
  const legL = mk('legL', 0.11, 0.86 - HIPS_Y, 0);
  const legR = mk('legR', -0.11, 0.86 - HIPS_Y, 0);
  hips.add(spine);
  spine.add(head, armL, armR);
  hips.add(legL, legR);

  const group = new THREE.Group();
  group.name = 'placeholder_model';
  group.add(hips);
  const material = new THREE.MeshLambertMaterial({ color: 0x9aa0a6 });
  const mesh = new THREE.SkinnedMesh(geo, material);
  mesh.name = 'placeholder_body';
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  group.add(mesh);
  group.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton([hips, spine, head, armL, armR, legL, legR]);
  mesh.bind(skeleton);
  return {
    group, mesh, material, bones: { hips, spine, head, armL, armR, legL, legR },
    tris: out.idx.length / 3, height: PLACEHOLDER_HEIGHT,
  };
}

// Scale a loaded body to targetHeight and move it so its lowest point sits on
// y = 0 (feet on the ground), whatever scale or offset the file uses.
export function fitModelToHeight(group, targetHeight = PLAYER_HEIGHT) {
  group.updateMatrixWorld(true);
  group.traverse((o) => {
    if (o.isSkinnedMesh && o.skeleton) o.skeleton.update();
  });
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group, true);
  if (box.isEmpty()) return { scale: 1, height: 0, sourceHeight: 0, minY: 0 };
  const sourceHeight = box.max.y - box.min.y;
  if (!(sourceHeight > 1e-5)) return { scale: 1, height: 0, sourceHeight: 0, minY: 0 };
  const s = targetHeight / sourceHeight;
  group.scale.multiplyScalar(s);
  group.position.y -= box.min.y * s;
  return { scale: s, height: sourceHeight * s, sourceHeight, minY: box.min.y };
}

// ---- small GLB reader (glTF 2.0 binary) ----------------------------------
const COMP = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const GLB_MAGIC = 0x46546c67, CHUNK_JSON = 0x4e4f534a, CHUNK_BIN = 0x004e4942;

function readComp(dv, off, type, normalized) {
  switch (type) {
    case 5120: { const v = dv.getInt8(off); return normalized ? Math.max(v / 127, -1) : v; }
    case 5121: { const v = dv.getUint8(off); return normalized ? v / 255 : v; }
    case 5122: { const v = dv.getInt16(off, true); return normalized ? Math.max(v / 32767, -1) : v; }
    case 5123: { const v = dv.getUint16(off, true); return normalized ? v / 65535 : v; }
    case 5125: return dv.getUint32(off, true);
    default: return dv.getFloat32(off, true);
  }
}

function readAccessor(g, buffers, bin, index) {
  const a = g.accessors[index];
  if (!a) throw new Error('missing accessor ' + index);
  const bv = g.bufferViews[a.bufferView];
  const T = COMP[a.componentType];
  const nc = NCOMP[a.type];
  const eb = T.BYTES_PER_ELEMENT;
  const stride = bv.byteStride || eb * nc;
  const base = (bv.byteOffset || 0) + (a.byteOffset || 0);
  let src = bv.buffer === 0 ? bin : buffers[bv.buffer];
  if (!src) throw new Error('missing buffer');
  const dv = new DataView(src);
  const out = new T(a.count * nc);
  for (let i = 0; i < a.count; i++) {
    for (let j = 0; j < nc; j++) out[i * nc + j] = readComp(dv, base + i * stride + j * eb, a.componentType, a.normalized);
  }
  return { array: out, nc, count: a.count, normalized: !!a.normalized, componentType: a.componentType };
}

function decodeDataURI(uri) {
  const i = uri.indexOf(',');
  const meta = uri.slice(0, i), data = uri.slice(i + 1);
  if (meta.includes(';base64')) {
    const s = atob(data);
    const u = new Uint8Array(s.length);
    for (let k = 0; k < s.length; k++) u[k] = s.charCodeAt(k);
    return u.buffer;
  }
  return new TextEncoder().encode(decodeURIComponent(data)).buffer;
}

export function parseGLB(buf) {
  const dv = new DataView(buf);
  if (buf.byteLength < 20 || dv.getUint32(0, true) !== GLB_MAGIC) throw new Error('not a GLB file');
  if (dv.getUint32(4, true) !== 2) throw new Error('not GLB version 2');
  const end = Math.min(dv.getUint32(8, true) || buf.byteLength, buf.byteLength);
  let g = null, bin = null, off = 12;
  while (off + 8 <= end) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
    const start = off + 8;
    if (type === CHUNK_JSON) g = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, start, len)));
    else if (type === CHUNK_BIN) bin = buf.slice(start, start + len);
    off = start + len;
  }
  if (!g) throw new Error('no JSON chunk');
  const buffers = (g.buffers || []).map((b, i) => {
    if (i === 0 && !b.uri && bin) return bin;
    if (b.uri && b.uri.startsWith('data:')) return decodeDataURI(b.uri);
    return null;
  });

  const nodes = g.nodes || [];
  const skinnedNodes = new Set();
  const jointSet = new Set();
  for (const s of g.skins || []) for (const j of s.joints) jointSet.add(j);
  nodes.forEach((n, i) => { if (n.mesh !== undefined && n.skin !== undefined) skinnedNodes.add(i); });

  // one object per glTF node, with a unique name so animation tracks bind
  const objs = nodes.map((n, i) => (jointSet.has(i) ? new THREE.Bone() : new THREE.Object3D()));
  const used = new Set();
  nodes.forEach((n, i) => {
    let nm = n.name || ('node_' + i);
    if (used.has(nm)) nm = nm + '_' + i;
    used.add(nm);
    objs[i].name = nm;
  });
  const parent = new Array(nodes.length).fill(-1);
  nodes.forEach((n, i) => { for (const c of n.children || []) parent[c] = i; });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  nodes.forEach((n, i) => {
    const o = objs[i];
    if (n.matrix) { m4.fromArray(n.matrix); m4.decompose(v, q, sc); o.position.copy(v); o.quaternion.copy(q); o.scale.copy(sc); }
    else {
      if (n.translation) o.position.fromArray(n.translation);
      if (n.rotation) o.quaternion.fromArray(n.rotation);
      if (n.scale) o.scale.fromArray(n.scale);
    }
  });
  const rootGroup = new THREE.Group();
  rootGroup.name = 'player_glb';
  nodes.forEach((n, i) => {
    if (parent[i] >= 0) objs[parent[i]].add(objs[i]);
    else rootGroup.add(objs[i]);
  });

  const texCache = [];
  const makeMaterial = (mi) => {
    const m = (g.materials || [])[mi] || {};
    const pbr = m.pbrMetallicRoughness || {};
    const c = pbr.baseColorFactor || [0.7, 0.7, 0.7, 1];
    const mat = new THREE.MeshLambertMaterial({ color: new THREE.Color().setRGB(c[0], c[1], c[2]) });
    mat.name = m.name || 'player_mat';
    return mat;
  };

  const skinned = [], plain = [];
  const skinnedInfo = [];
  nodes.forEach((n, i) => {
    if (n.mesh === undefined) return;
    const gm = g.meshes[n.mesh];
    if (!gm) return;
    for (const prim of gm.primitives || []) {
      if (prim.mode !== undefined && prim.mode !== 4) continue;
      const at = prim.attributes || {};
      if (at.POSITION === undefined) continue;
      const geo = new THREE.BufferGeometry();
      const pos = readAccessor(g, buffers, bin, at.POSITION);
      geo.setAttribute('position', new THREE.Float32BufferAttribute(Float32Array.from(pos.array), 3));
      if (at.NORMAL !== undefined) {
        const nor = readAccessor(g, buffers, bin, at.NORMAL);
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(Float32Array.from(nor.array), 3));
      } else geo.computeVertexNormals();
      const isSkinned = n.skin !== undefined && at.JOINTS_0 !== undefined && at.WEIGHTS_0 !== undefined;
      if (isSkinned) {
        const jt = readAccessor(g, buffers, bin, at.JOINTS_0);
        const si = new Uint16Array(jt.count * 4);
        for (let k = 0; k < si.length; k++) si[k] = jt.array[k];
        geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
        const wt = readAccessor(g, buffers, bin, at.WEIGHTS_0);
        const sw = new Float32Array(wt.count * 4);
        let sum = 0;
        for (let k = 0; k < sw.length; k++) { sw[k] = wt.array[k]; sum += sw[k]; }
        if (sum > 0 && Math.abs(sum - 4) > 0.01 && Math.abs(sum - sw.length) > 0.01) { /* keep as read */ }
        geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
      }
      if (prim.indices !== undefined) {
        const ix = readAccessor(g, buffers, bin, prim.indices);
        geo.setIndex(ix.componentType === 5125 ? new THREE.Uint32BufferAttribute(Uint32Array.from(ix.array), 1) : new THREE.Uint16BufferAttribute(Uint16Array.from(ix.array), 1));
      }
      const mat = makeMaterial(prim.material);
      if (isSkinned) {
        const mesh = new THREE.SkinnedMesh(geo, mat);
        mesh.name = (objs[i].name || 'mesh') + '_skinned';
        skinned.push(mesh);
        skinnedInfo.push({ mesh, node: i, skin: n.skin });
      } else {
        const mesh = new THREE.Mesh(geo, mat);
        mesh.name = (objs[i].name || 'mesh') + '_mesh';
        plain.push(mesh);
        // a non-skinned mesh keeps its node transform
        mesh.position.copy(objs[i].position);
        mesh.quaternion.copy(objs[i].quaternion);
        mesh.scale.copy(objs[i].scale);
        const p = objs[i].parent || rootGroup;
        p.add(mesh);
      }
    }
  });

  rootGroup.updateMatrixWorld(true);

  // skeletons: glTF joints and inverse bind matrices
  const skeletons = (g.skins || []).map((s) => {
    const bones = s.joints.map((j) => objs[j]);
    let inverses = null;
    if (s.inverseBindMatrices !== undefined) {
      const ib = readAccessor(g, buffers, bin, s.inverseBindMatrices).array;
      inverses = [];
      for (let k = 0; k < s.joints.length; k++) inverses.push(new THREE.Matrix4().fromArray(ib, k * 16));
    }
    return new THREE.Skeleton(bones, inverses || undefined);
  });
  for (const info of skinnedInfo) {
    const sk = skeletons[info.skin];
    if (!sk) continue;
    // In glTF a skinned mesh ignores its own node transform: bind with identity.
    info.mesh.position.set(0, 0, 0);
    info.mesh.quaternion.identity();
    info.mesh.scale.set(1, 1, 1);
    info.mesh.bind(sk, new THREE.Matrix4());
    info.mesh.frustumCulled = false;
    // A skinned mesh ignores its node transform in glTF: keep it at the root.
    rootGroup.add(info.mesh);
  }

  // animation clips: rotation, translation and scale tracks
  const clips = [];
  (g.animations || []).forEach((an, ai) => {
    const tracks = [];
    for (const ch of an.channels || []) {
      const target = ch.target || {};
      if (target.node === undefined) continue;
      const obj = objs[target.node];
      const prop = target.path === 'rotation' ? 'quaternion' : target.path === 'translation' ? 'position' : target.path === 'scale' ? 'scale' : null;
      if (!prop) continue;
      const s = (an.samplers || [])[ch.sampler];
      if (!s) continue;
      const tin = readAccessor(g, buffers, bin, s.input).array;
      const out = readAccessor(g, buffers, bin, s.output);
      let arr = out.array, nc = out.nc, cnt = out.count;
      if (s.interpolation === 'CUBICSPLINE') {
        // each key is [in tangent, value, out tangent]: keep the value
        const pick = new Float32Array(tin.length * nc);
        for (let k = 0, w = 0; k < cnt; k += 3) for (let j = 0; j < nc; j++) pick[w++] = arr[k * nc + nc + j];
        arr = pick;
      }
      const track = new THREE.KeyframeTrack(`${obj.name}.${prop}`, Float32Array.from(tin), Float32Array.from(arr));
      if (s.interpolation === 'STEP') track.setInterpolation(THREE.InterpolateDiscrete);
      tracks.push(track);
    }
    if (tracks.length) clips.push(new THREE.AnimationClip(an.name || ('clip_' + ai), -1, tracks));
  });

  let tris = 0;
  for (const m of [...skinned, ...plain]) {
    const geo = m.geometry;
    tris += (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
  }
  return { group: rootGroup, skinned, meshes: [...skinned, ...plain], skeletons, clips, tris: Math.round(tris) };
}

export let lastLoadError = '';

export async function loadGLB(url) {
  let buf = null;
  lastLoadError = '';
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) { lastLoadError = 'HTTP ' + res.status; return null; }
    buf = await res.arrayBuffer();
  } catch (e) { lastLoadError = 'fetch: ' + (e && e.message ? e.message : e); return null; }
  // A missing file can come back as a 404 or as the site's fallback page:
  // anything that is not a GLB just means "no model here", with no noise.
  if (buf.byteLength < 20 || new DataView(buf).getUint32(0, true) !== GLB_MAGIC) {
    lastLoadError = 'not a GLB file';
    return null;
  }
  try {
    return parseGLB(buf);
  } catch (e) {
    lastLoadError = String((e && e.message) || e);
    console.warn('Studio: could not read ' + url + ':', e && e.message ? e.message : e);
    return null;
  }
}
