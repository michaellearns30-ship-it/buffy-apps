// One scene, one camera, one merged mesh for all solids, and a ground texture
// painted straight from the world grid. No post-processing, no second camera.

import * as THREE from './vendor/three.module.js';
import { ART, styleColour, hexToRgb01, normalizeStyleKey, LEGO_BRICK_COLORS } from './art.js';
import { Mesh, addBuilding, addTree, addBush, addRock, addLamp, addBench, addWallSegment, addBridge, addSnow, fenceLayout, addFencePost, addFencePanel, TREE_FORMS, TREE_SIZE, realTreeSize, buildingSize } from './shapes.js';
import { bridgeLayout } from './bridge.js';
import { addCar, addPlatform, addTrack } from './chicago.js';
import { N, WORLD, CELL, HALF, SURF, eraOf } from './world.js';
import { BAKE_SIZE, GROUND_SEG, SUN_DIR, bakeSources, bakeTilePixels, shadowAt, encodeLightRLE, decodeLightRLE, quantizeLight, dequantizeLight } from './light.js';

// Plain display colours everywhere: no linear conversion, so the palette on
// screen is the palette in art.js.
THREE.ColorManagement.enabled = false;

// Realistic tree near/far overlap: card opacity follows camera travel over
// this short fixed distance (studio units, 1 unit = 2 m).
const TREE_FADE_DIST = 1.0;
const TREE_SHADOW_STEP = 12;
const TREE_SHADOW_HALF = 25;
const SKY_COMMON = `
uniform vec3 uHorizon;
uniform vec3 uZenith;
vec3 skyDome(float up) {
  return mix(uHorizon, uZenith, smoothstep(0.0, 0.55, clamp(up, 0.0, 1.0)));
}`;
const HAZE_COMMON = `
vec3 applyHaze(vec3 col, vec3 wp) {
  vec3 dv = wp - uCamPos;
  float d2 = max(dot(dv, dv), 1e-6);
  vec3 dir = dv * inversesqrt(d2);
  return mix(col, skyDome(dir.y), smoothstep(17.5, 60.0, sqrt(d2)));
}`;
const SUN_GLOW = `
  float sd = max(dot(normalize(vSkyDir), uSunDir), 0.0);
  float s2 = sd * sd;
  float s4 = s2 * s2;
  float s8 = s4 * s4;
  float s16 = s8 * s8;
  float s32 = s16 * s16;
  float s64 = s32 * s32;
  float s128 = s64 * s64;
  float s256 = s128 * s128;
  float s512 = s256 * s256;
  float s1024 = s512 * s512;
  c += vec3(1.0, 0.78, 0.50) * s8 * 0.23;
  c += vec3(1.0, 0.86, 0.62) * s64 * 0.18;
  c += vec3(1.0, 0.96, 0.86) * s1024 * 0.60;
`;

const GROUND_VERT = `
attribute float aLight;
varying vec2 vUv;
varying vec2 vGPos;
varying float vDepth;
varying float vLight;
void main() {
  vUv = uv;
  vGPos = (modelMatrix * vec4(position, 1.0)).xz;
  vLight = aLight;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}
`;

const GROUND_FRAG = `
precision highp float;
uniform sampler2D uIds;
uniform sampler2D uSeasonId;
uniform sampler2D uSeasonAmt;
uniform float uSeasonOn;
uniform sampler2D uShade;
uniform sampler2D uGlow;
uniform sampler2D uTexAsphalt;
uniform sampler2D uTexSidewalk;
uniform sampler2D uTexGrass;
uniform float uTexOn;
uniform sampler2D uBake;
uniform float uBakeOn;
uniform float uBakedOn;
uniform float uShadeOn;
uniform vec3 uShadowCol;
uniform float uN;
uniform int uStyle;
uniform float uTime;
uniform float uWet;
uniform vec3 g1, g2, g3, g4, g5, g6;
uniform vec3 uFogColor;
uniform float uFogNear, uFogFar;
uniform vec3 uSunDir;
uniform vec3 uCamPos;
${SKY_COMMON}
${HAZE_COMMON}
varying vec2 vUv;
varying vec2 vGPos;
varying float vDepth;
varying float vLight;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float idAt(vec2 uv) { return floor(texture2D(uIds, uv).r * 255.0 + 0.5); }
// grass and wildflower cells are one surface, so no seams inside a lawn
float cls(float id) { return (id > 5.5 || (id > 0.5 && id < 1.5)) ? 1.0 : id; }

vec3 surface(float id) {
  if (id < 1.5) return g1;
  if (id < 2.5) return g2;
  if (id < 3.5) return g3;
  if (id < 4.5) return g4;
  if (id < 5.5) return g5;
  return g6;
}

void main() {
  // plane v runs from +z to -z, grid rows run from -z to +z
  vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
  float blk = 1.0;
  if (uStyle == 2) blk = 4.0;
  float texel = blk / uN;
  vec2 q = (floor(uv * uN / blk) + 0.5) * texel;
  // The red channel is the cell id; the green channel is the lane-line mask
  // (0 none, 1..6 centre/edge lines). One read gives both.
  vec2 idg = texture2D(uIds, q).rg;
  float id = floor(idg.r * 255.0 + 0.5);
  float rl = idg.g * 255.0;
  // a cell with no ground yet is grass, so tiles join edge to edge with no gap
  if (id < 0.5) id = 1.0;

  vec3 col = surface(id);
  float e = uStyle == 1 ? 2.0 : 1.0;
  float idL = idAt(q - vec2(texel * e, 0.0));
  float idR = idAt(q + vec2(texel * e, 0.0));
  float idD = idAt(q - vec2(0.0, texel * e));
  float idU = idAt(q + vec2(0.0, texel * e));
  float c0 = cls(id);
  bool edge = (cls(idL) != c0) || (cls(idR) != c0) || (cls(idD) != c0) || (cls(idU) != c0);

  if (uStyle == 0) {
    // damp grey-blue look, dark seams, wet patches on the road
    float n = hash(floor(uv * 420.0));
    col *= 0.96 + n * 0.07;
    float wetPatch = smoothstep(0.52, 0.92, hash(floor(uv * 34.0)));
    col = mix(col, col * 0.66, wetPatch * uWet * (id > 1.5 && id < 4.5 ? 1.0 : 0.35));
    if (edge) col *= 0.76;
    if (id > 2.5 && id < 3.5) {
      float grout = smoothstep(0.48, 0.5, abs(fract(uv.x * 3.0) - 0.5));
      col *= 1.0 - grout * 0.12;
    }
    if (id > 4.5) {
      float w = sin((uv.x + uv.y) * 26.0 + uTime * 0.8) * 0.5 + 0.5;
      col *= 0.9 + w * 0.12;
    }
  } else if (uStyle == 1) {
    // cartoon: flat bold colour, heavy dark seam at region borders, lawn one tone
    vec3 base = surface(cls(id));
    vec2 cf = fract(uv * uN);
    float ink = 0.0;
    if (edge) {
      if (cls(idL) != c0) ink = max(ink, 1.0 - smoothstep(0.04, 0.13, cf.x));
      if (cls(idR) != c0) ink = max(ink, 1.0 - smoothstep(0.04, 0.13, 1.0 - cf.x));
      if (cls(idD) != c0) ink = max(ink, 1.0 - smoothstep(0.04, 0.13, cf.y));
      if (cls(idU) != c0) ink = max(ink, 1.0 - smoothstep(0.04, 0.13, 1.0 - cf.y));
    }
    base = mix(base, vec3(0.07, 0.05, 0.05), ink * 0.94);
    if (id > 1.5 && id < 3.5) {
      float band = smoothstep(0.46, 0.5, abs(fract(uv.x * 2.0) - 0.5));
      base *= 1.0 - band * 0.10;
    }
    col = base;
  } else if (uStyle == 2) {
    // stepped blocks, flat colour, hard edge
    // flowers are part of the lawn (same class as grass), so a block takes the
    // lawn colour, and only water gets the moving ripple stripes
    col = surface(cls(id));
    if (edge) col = mix(col, vec3(0.08, 0.1, 0.14), 0.85);
    if (id > 4.5 && id < 5.5) {
      float w = step(0.5, fract((uv.x + uv.y) * 8.0 + uTime * 0.35));
      col = mix(col, col * 0.84, w);
    }
  } else if (uStyle == 3) {
    // paper: pale card, a faint paper fibre, very light fold lines every unit,
    // one flat sheet of blue for water and a soft shadow under each object
    vec3 base = surface(cls(id));
    float fibre = hash(floor(uv * 780.0)) * 0.03 + hash(floor(uv * 97.0)) * 0.025;
    base *= 0.985 + fibre;
    vec2 grid = abs(fract(uv * 64.0 + 0.5) - 0.5);
    float fold = 1.0 - smoothstep(0.012, 0.05, min(grid.x, grid.y));
    base = mix(base, base * 1.06, fold * 0.6);
    if (id > 4.5 && id < 5.5) base *= 0.97;
    float sh = uShadeOn > 0.001 ? texture2D(uShade, uv).r * uShadeOn : 0.0;
    base = mix(base, uShadowCol, sh * 0.85);
    if (edge) base *= 0.97;
    col = base;
  } else if (uStyle == 4) {
    // low-poly: flat colour with big soft patches of two or three tones, no
    // small noise, and a flat blue sheet for water with a few angular facets
    vec3 base = surface(cls(id));
    float p1 = sin(uv.x * 0.55 + sin(uv.y * 0.42) * 1.7) * 0.5 + 0.5;
    float p2 = sin(uv.y * 0.78 + sin(uv.x * 0.61) * 1.4 + 2.1) * 0.5 + 0.5;
    base = mix(base, base * 1.08, smoothstep(0.45, 0.92, p1) * 0.6);
    base = mix(base, base * 0.92, smoothstep(0.5, 0.95, p2) * 0.5);
    if (id > 4.5 && id < 5.5) {
      vec2 g = uv * 7.0;
      float tri = step(fract(g.x) + fract(g.y), 1.0);
      float t = hash(floor(g) + vec2(tri, 0.0));
      base = mix(base, base * 1.14, step(0.5, t) * 0.85);
      base = mix(base, base * 0.88, step(0.82, t) * 0.7);
    }
    // one soft shadow blob under each object, baked once, same as paper
    float sh = uShadeOn > 0.001 ? texture2D(uShade, uv).r * uShadeOn : 0.0;
    base = mix(base, uShadowCol, sh * 0.9);
    if (edge) base *= 0.94;
    col = base;
  } else if (uStyle == 5) {
    // neon night: dark wet asphalt, with painted lamp pools and long soft
    // streaks of the sign colours. No real reflection, no extra pass.
    vec3 base = surface(cls(id)) * 0.9;
    float grain = hash(floor(uv * 160.0)) * 0.05;
    base *= 0.95 + grain;
    vec3 glow = texture2D(uGlow, uv).rgb;
    base += glow * 1.15;
    // small rain rings on the wet ground: a few sums per pixel, no extra pass
    vec2 rp = uv * 7.0;
    vec2 rc = floor(rp);
    vec2 rf = fract(rp) - 0.5;
    float ph = fract(uTime * 0.5 + hash(rc));
    float ring = smoothstep(0.035, 0.0, abs(length(rf) - ph * 0.42)) * (1.0 - ph);
    base += vec3(0.30, 0.40, 0.52) * ring * 0.55;
    if (edge) base *= 0.88;
    col = base;
  } else if (uStyle == 7) {
    // realistic: daylight ground. Three small photo tiles carry the asphalt,
    // sidewalk and lawn; until they load, or if they fail, painted grain and
    // joints draw instead. One texture read per pixel.
    vec3 base = surface(cls(id));
    if (uTexOn > 0.5) {
      if ((id > 0.5 && id < 1.5) || id > 5.5) {
        vec3 p = texture2D(uTexGrass, vGPos / 3.0).rgb;
        base *= clamp(p / vec3(0.471, 0.513, 0.348), 0.62, 1.24);
      } else if (id > 1.5 && id < 2.5) {
        vec3 p = texture2D(uTexAsphalt, vGPos / 5.0).rgb;
        base *= vec3(0.61, 0.62, 0.65) * clamp(p / vec3(0.352, 0.349, 0.363), 0.55, 1.50);
      } else if (id > 2.5 && id < 3.5) {
        vec3 p = texture2D(uTexSidewalk, vGPos / 1.25).rgb;
        base = mix(base, p * vec3(0.98, 0.96, 0.92), 0.88);
      } else {
        float grain = hash(floor(uv * 300.0)) * 0.06;
        base *= 0.96 + grain;
      }
    } else {
      float grain = hash(floor(uv * 300.0)) * 0.07 + hash(floor(uv * 47.0)) * 0.04;
      base *= 0.95 + grain;
      float worn = sin(uv.x * 8.0 + sin(uv.y * 6.0)) * 0.5 + 0.5;
      base = mix(base, base * 1.06, smoothstep(0.55, 0.9, worn) * 0.35);
      if (id > 2.5 && id < 3.5) {
        vec2 pj = abs(fract(uv * 256.0) - 0.5);
        float joint = smoothstep(0.46, 0.5, max(pj.x, pj.y));
        base *= 1.0 - joint * 0.12;
      }
    }
    if (id > 2.5 && id < 3.5) {
      // damp sidewalk after rain: a darker tone and a soft sheen that is
      // strongest at the road edge and fades to dry further out. The green
      // id-channel holds the nearest road direction and distance for the cell,
      // so this costs no extra texture read in the frame.
      vec2 cf = fract(uv * uN);
      if (rl > 0.5) {
        float code = rl - 1.0;
        float dir = floor(code / 4.0);
        float k = floor(code - dir * 4.0) + 1.0;
        float dRoad = (k - 1.0) + (dir < 0.5 ? cf.x : (dir < 1.5 ? 1.0 - cf.x : (dir < 2.5 ? cf.y : 1.0 - cf.y)));
        float wet = 1.0 - smoothstep(0.0, 3.0, dRoad);
        if (wet > 0.001) {
          vec3 sky = mix(uFogColor, vec3(0.80, 0.88, 0.93), 0.35);
          base *= mix(1.0, 0.52, wet);
          base = mix(base, base * vec3(0.92, 0.96, 1.02), wet * 0.6);
          base += sky * wet * 0.20;
        }
      }
    }
    if (id > 4.5 && id < 5.5) {
      float w = sin((uv.x + uv.y) * 22.0 + uTime * 0.6) * 0.5 + 0.5;
      base *= 0.95 + w * 0.07;
    }
    // kerb strip on road cells that touch a sidewalk, and a dashed pale centre
    // line on wide roads only. The lane mask is a tiny per-tile texture built
    // once on the CPU; nothing extra is drawn in the frame.
    if (id > 1.5 && id < 2.5) {
      // shallow wet-road puddles: a few soft oval patches on the asphalt.
      // They show the pale sky colour and a small sun glint; no extra draw.
      vec2 pc = floor(vGPos / 6.5);
      vec2 pf = fract(vGPos / 6.5) - 0.5;
      float ph = mod(pc.x + pc.y, 3.0);
      if (ph < 1.5) {
        vec2 po = vec2(fract(pc.x * 0.37 + pc.y * 0.19), fract(pc.x * 0.23 + pc.y * 0.41)) - 0.5;
        vec2 pd = (pf - po * 0.42) * vec2(1.0, 1.0 + fract(pc.x * 0.17 + pc.y * 0.29) * 0.55);
        float pr = 0.15 + fract(pc.x * 0.53 + pc.y * 0.31) * 0.10;
        float pl = length(pd);
        float pm = 1.0 - smoothstep(pr * 0.62, pr, pl);
        // dark wet rim just outside the water edge, soft on both sides
        float rim = smoothstep(pr * 0.78, pr * 0.98, pl) * (1.0 - smoothstep(pr * 0.98, pr * 1.14, pl));
        base *= 1.0 - rim * 0.30;
        if (pm > 0.002) {
          // view vector from this ground point to the camera
          vec3 Vv = vec3(uCamPos.x - vGPos.x, uCamPos.y, uCamPos.z - vGPos.y);
          vec3 V = Vv * inversesqrt(dot(Vv, Vv));
          // ripple normal and reflected view ray, shared sun and sky with glass
          vec2 rip = vec2(sin(vGPos.x * 3.1 + uTime * 0.7), cos(vGPos.y * 2.7 - uTime * 0.5)) * 0.028;
          vec3 N = vec3(rip.x, 1.0, rip.y);
          N *= inversesqrt(dot(N, N));
          vec3 R = reflect(-V, N);
          vec2 rh = R.xz * inversesqrt(max(dot(R.xz, R.xz), 1e-6));
          vec2 sh = uSunDir.xz * inversesqrt(max(dot(uSunDir.xz, uSunDir.xz), 1e-6));
          float sunFace = max(dot(rh, sh), 0.0);
          float skyAmt = mix(0.42, 0.72, 1.0 - clamp(V.y, 0.0, 1.0)) * (0.72 + 0.28 * sunFace);
          vec3 sky = skyDome(R.y);
          base = mix(base, base * 0.62, pm * 0.55);
          base = mix(base, sky, pm * skyAmt);
          // sun glint follows the real sun direction and the camera view
          float sd = max(dot(R, uSunDir), 0.0);
          float s2 = sd * sd;
          float s4 = s2 * s2;
          float s8 = s4 * s4;
          float s16 = s8 * s8;
          float s32 = s16 * s16;
          float s64 = s32 * s32;
          float glint = s64 * s32 * s16 * s8;
          glint *= 0.75 + 0.25 * sin(vGPos.x * 2.7 + vGPos.y * 3.1 + uTime * 0.6);
          base += vec3(1.0, 0.97, 0.86) * glint * pm * 1.25;
        }
      }
      vec2 cf = fract(uv * uN);
      float kerb = 0.0, seam = 0.0;
      if (idL > 2.5 && idL < 3.5) {
        kerb = max(kerb, 1.0 - smoothstep(0.18, 0.28, cf.x));
        seam = max(seam, smoothstep(0.26, 0.31, cf.x) * (1.0 - smoothstep(0.31, 0.36, cf.x)));
      }
      if (idR > 2.5 && idR < 3.5) {
        kerb = max(kerb, smoothstep(0.72, 0.82, cf.x));
        seam = max(seam, smoothstep(0.64, 0.69, cf.x) * (1.0 - smoothstep(0.69, 0.74, cf.x)));
      }
      if (idD > 2.5 && idD < 3.5) {
        kerb = max(kerb, 1.0 - smoothstep(0.18, 0.28, cf.y));
        seam = max(seam, smoothstep(0.26, 0.31, cf.y) * (1.0 - smoothstep(0.31, 0.36, cf.y)));
      }
      if (idU > 2.5 && idU < 3.5) {
        kerb = max(kerb, smoothstep(0.72, 0.82, cf.y));
        seam = max(seam, smoothstep(0.64, 0.69, cf.y) * (1.0 - smoothstep(0.69, 0.74, cf.y)));
      }
      if (kerb > 0.0) {
        vec3 skyC = mix(uFogColor, vec3(0.80, 0.88, 0.93), 0.35);
        vec3 curb = mix(vec3(0.36, 0.38, 0.38), skyC, 0.24);
        base = mix(base, curb, kerb * 0.9);
        base *= 1.0 - seam * 0.22;
      }
      if (rl > 8.5) {
        // stop line at one corner: solid pale bar across the top of the cell
        float line = 1.0 - smoothstep(0.40, 0.48, cf.y);
        base = mix(base, vec3(0.86, 0.84, 0.74), line * 0.85);
      } else if (rl > 6.5) {
        // solid pale edge line: 7 = east edge (cf.x 0.2), 8 = west edge (0.8)
        float ex = rl < 7.5 ? 0.2 : 0.8;
        float line = 1.0 - smoothstep(0.08, 0.16, abs(cf.x - ex));
        base = mix(base, vec3(0.86, 0.84, 0.74), line * 0.85);
      } else if (rl > 0.5) {
        float d = 1.0, along = 0.0;
        if (rl < 1.5) { d = abs(cf.x - 0.5); along = vGPos.y; }
        else if (rl < 2.5) { d = cf.x; along = vGPos.y; }
        else if (rl < 3.5) { d = 1.0 - cf.x; along = vGPos.y; }
        else if (rl < 4.5) { d = abs(cf.y - 0.5); along = vGPos.x; }
        else if (rl < 5.5) { d = cf.y; along = vGPos.x; }
        else { d = 1.0 - cf.y; along = vGPos.x; }
        float dash = step(0.5, fract(along * 0.55));
        float line = (1.0 - smoothstep(0.10, 0.18, d)) * dash;
        base = mix(base, vec3(0.86, 0.84, 0.74), line * 0.85);
      }
    }
    // flat soft shadow patch under house edges and trees: one small read.
    // A tile with baked ground corners skips this old patch and uses the
    // baked corner light instead, so there is one ground shadow system.
    float sh = (uBakedOn > 0.5) ? 0.0 : (uShadeOn > 0.001 ? texture2D(uShade, uv).r * uShadeOn : 0.0);
    base = mix(base, uShadowCol, sh * 0.78);
    if (uBakedOn > 0.5) {
      float gl = clamp(vLight, 0.0, 1.0);
      base *= mix(vec3(0.58, 0.64, 0.76), vec3(1.0), gl);
    }
    if (edge) base *= 0.93;
    col = base;
  } else if (uStyle == 8) {
    // lego: bright plastic baseplate with a grid of round studs on top
    vec3 base = surface(cls(id));
    base *= 0.98;
    if (id > 4.5 && id < 5.5) {
      float w = step(0.5, fract((uv.x + uv.y) * 8.0 + uTime * 0.3));
      base = mix(base, base * 0.86, w);
    } else {
      vec2 sp = fract(uv * 64.0 / 0.4) - 0.5;
      float sd = length(sp);
      float stud = 1.0 - smoothstep(0.22, 0.28, sd);
      float ring = smoothstep(0.20, 0.27, sd) * (1.0 - smoothstep(0.3, 0.36, sd));
      base *= 0.95;
      base += vec3(0.15) * stud;
      base *= 1.0 - ring * 0.24;
    }
    if (edge) base *= 0.92;
    col = base;
  } else if (uStyle == 9) {
    // anime: clean flat pastel lawn, thin ink line at region borders, light ripple
    vec3 base = surface(cls(id));
    vec2 cf = fract(uv * uN);
    float ink = 0.0;
    if (edge) {
      if (cls(idL) != c0) ink = max(ink, 1.0 - smoothstep(0.02, 0.07, cf.x));
      if (cls(idR) != c0) ink = max(ink, 1.0 - smoothstep(0.02, 0.07, 1.0 - cf.x));
      if (cls(idD) != c0) ink = max(ink, 1.0 - smoothstep(0.02, 0.07, cf.y));
      if (cls(idU) != c0) ink = max(ink, 1.0 - smoothstep(0.02, 0.07, 1.0 - cf.y));
    }
    base = mix(base, vec3(0.10, 0.13, 0.22), ink * 0.72);
    if (id > 1.5 && id < 3.5) {
      float band = smoothstep(0.475, 0.5, abs(fract(uv.x * 2.0) - 0.5));
      base *= 1.0 - band * 0.05;
    }
    if (id > 4.5 && id < 5.5) {
      float w = sin((uv.x + uv.y) * 24.0 + uTime * 0.7) * 0.5 + 0.5;
      base *= 0.94 + w * 0.1;
    }
    col = base;
  } else {
    // clay: warm matte ground with gentle lumps, soft shadow blobs where a
    // piece meets the ground, and a smooth flat blue for water
    vec3 base = surface(cls(id));
    if (id > 4.5 && id < 5.5) {
      base *= 0.985 + 0.015 * sin(uv.x * 0.9 + uv.y * 0.6);
    } else {
      float lump = sin(uv.x * 0.34 + sin(uv.y * 0.27) * 1.9) * sin(uv.y * 0.31 + sin(uv.x * 0.22) * 1.7) * 0.5 + 0.5;
      float thumb = sin(uv.x * 1.9 + uv.y * 1.3) * sin(uv.y * 2.3 - uv.x * 1.1) * 0.5 + 0.5;
      base *= 0.93 + lump * lump * 0.1 + thumb * 0.04;
    }
    float sh = uShadeOn > 0.001 ? texture2D(uShade, uv).r * uShadeOn : 0.0;
    base = mix(base, uShadowCol, sh * 0.7);
    if (edge) base *= 0.93;
    col = base;
  }

  // season patches: the season is read from one texture with no smoothing, and
  // the strength from a second one that is smoothed, so the edge of a patch is
  // a soft fade and never a ring. Only the ground takes it (grass, flowers, dirt).
  // A map with no patch at all skips the whole block, so it costs nothing.
  if (uSeasonOn > 0.5) {
    float sid = floor(texture2D(uSeasonId, uv).r * 255.0 + 0.5);
    float samt = texture2D(uSeasonAmt, uv).r;
    if (samt > 0.004 && ((id > 0.5 && id < 1.5) || (id > 3.5 && id < 4.5) || id > 5.5)) {
      vec3 sc = col;
      if (sid < 1.5) sc = mix(col, vec3(0.66, 0.42, 0.17), 0.62);       // autumn: dry and warm
      else if (sid < 2.5) sc = mix(col, vec3(0.88, 0.92, 0.95), 0.74);  // winter: pale
      else sc = mix(col, vec3(0.40, 0.72, 0.28), 0.55);                // spring: fresh green
      col = mix(col, sc, samt);
    }
  }

  // baked light: one texture read. R = shadow, G = warm pool from lamps and
  // porch lights. Shadowed ground goes cooler and keeps a little sky fill, so
  // it is never flat black. A tile with no bake skips this whole block, so it
  // costs nothing there. No real light is drawn per frame, only this lookup.
  if (uBakeOn > 0.5) {
    vec3 bk = texture2D(uBake, uv).rgb;
    col = mix(col, col * vec3(0.56, 0.65, 0.82) + vec3(0.018, 0.026, 0.044), bk.r);
    if (uStyle == 3 || uStyle == 4 || uStyle == 6 || uStyle == 9) {
      // pale styles (paper, low-poly, clay, anime): tint toward warm amber
      // instead of adding, so a lamp pool stays a soft glow
      col = mix(col, col * vec3(1.06, 0.93, 0.72) + vec3(0.10, 0.05, 0.0), bk.g * 0.9);
    } else {
      col += vec3(1.0, 0.76, 0.46) * bk.g * 0.85;
    }
  }

  if (uStyle == 7) {
    col = applyHaze(col, vec3(vGPos.x, 0.0, vGPos.y));
  } else {
    float fog = smoothstep(uFogNear, uFogFar, vDepth);
    col = mix(col, uFogColor, fog);
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

// Dry, pale and fresh grass for the three seasons.
const SEASON_TUFT = { 1: '#b98a3c', 2: '#c8d0cc', 3: '#7cc24a' };

function groundGeometry(seg = GROUND_SEG) {
  const g = new THREE.PlaneGeometry(WORLD, WORLD, seg, seg);
  g.rotateX(-Math.PI / 2);
  const n = (seg + 1) * (seg + 1);
  g.setAttribute('aLight', new THREE.Float32BufferAttribute(new Float32Array(n), 1));
  return g;
}

function tuftGeometry(style) {
  const pos = [], nor = [], col = [], idx = [];
  const addQuad = (ax, az, bx, bz, h, w) => {
    const dx = bx - ax, dz = bz - az;
    const l = Math.hypot(dx, dz) || 1;
    const nx = (-dz / l) * w, nz = (dx / l) * w;
    const base = pos.length / 3;
    pos.push(ax - nx, 0, az - nz, ax + nx, 0, az + nz, bx + nx, h, bz + nz, bx - nx, h, bz - nz);
    for (let i = 0; i < 4; i++) { nor.push(0, 1, 0); col.push(1, 1, 1); }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const addTri = (ax, az, bx, bz, hh) => {
    const base = pos.length / 3;
    pos.push(ax, 0, az, bx, 0, bz, (ax + bx) / 2, hh, (az + bz) / 2);
    for (let i = 0; i < 3; i++) { nor.push(0, 1, 0); col.push(1, 1, 1); }
    idx.push(base, base + 1, base + 2);
  };
  const h = style.grass.height;
  if (style.lowpoly) {
    // low-poly: two low wide triangles, so a tuft reads as grass and not as a
    // small tree
    addTri(-0.3, 0, 0.3, 0, h);
    addTri(0, -0.3, 0, 0.3, h * 0.7);
  } else if (style.paper) {
    // paper: two narrow standing cards, like a small strip of card
    addQuad(-0.035, 0, 0.035, 0, h, 0.035);
    addQuad(0, -0.035, 0, 0.035, h * 0.72, 0.035);
  } else if (style.flat) {
    addQuad(-0.1, 0, 0.1, 0, h, 0.1);
    addQuad(0, -0.1, 0, 0.1, h * 0.85, 0.1);
  } else if (style.blocky) {
    addQuad(-0.07, 0, 0.07, 0, h, 0.07);
    addQuad(0, -0.07, 0, 0.07, h * 0.8, 0.07);
  } else if (style.clay) {
    // clay: one small rounded blob, so a tuft reads as a soft pinch of clay
    const r = 0.11, cyy = h * 0.38, ry = h * 0.46, seg = 6, rings = 3;
    for (let j = 0; j < rings; j++) {
      const t0 = (j / rings) * Math.PI, t1 = ((j + 1) / rings) * Math.PI;
      for (let i = 0; i < seg; i++) {
        const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
        const b = pos.length / 3;
        for (const [t, a] of [[t0, a0], [t1, a0], [t1, a1], [t0, a1]]) {
          pos.push(Math.sin(t) * Math.cos(a) * r, cyy + Math.cos(t) * ry, Math.sin(t) * Math.sin(a) * r);
          nor.push(Math.sin(t) * Math.cos(a), Math.cos(t) * 0.85, Math.sin(t) * Math.sin(a));
          col.push(1, 1, 1);
        }
        idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
      }
    }
  } else {
    addQuad(-0.035, 0, 0.035, 0.015, h, 0.035);
    addQuad(0.015, -0.035, -0.015, 0.035, h * 0.9, 0.035);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

function flowerGeometry() {
  const pos = [0, 0.02, 0, -0.07, 0.16, 0, 0.07, 0.16, 0, 0, 0.02, 0, 0, 0.16, -0.07, 0, 0.16, 0.07];
  const nor = [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0];
  const col = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

export class View {
  constructor(canvas) {
    this.canvas = canvas;
    this.styleKey = 'chicago';
    this.style = ART.chicago;
    this.shadows = true;
    this.solidMats = new Map();
    this.outlineMats = new Map();
    this.styleSel = null;
    this.time = 0;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.setPixelRatio(1);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.autoClear = true;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(64, 1, 0.5, 160);
    this.camera.layers.enable(1);
    this.target = new THREE.Vector3(0, 0, 0);
    this.dist = 17;
    this.phi = 0.9;
    this.theta = 0.0;

    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1.4);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 1.1);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(512, 512);
    this.sun.shadow.camera.left = -TREE_SHADOW_HALF;
    this.sun.shadow.camera.right = TREE_SHADOW_HALF;
    this.sun.shadow.camera.top = TREE_SHADOW_HALF;
    this.sun.shadow.camera.bottom = -TREE_SHADOW_HALF;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 70;
    this.sun.shadow.bias = -0.0006;
    this.sun.target = new THREE.Object3D();
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    // Weak light from the far side. Without it, bark, leaves and rock turn
    // black whenever the sun is behind them.
    this.fill = new THREE.DirectionalLight(0xffffff, 0.6);
    this.fill.castShadow = false;
    this.fill.target = new THREE.Object3D();
    this.scene.add(this.fill);
    this.scene.add(this.fill.target);

    // one shared clock for every leaf and every far tree: one pass on the GPU
    this.windUniform = { value: 0 };
    this.farMesh = null;
    this.leafMesh = null;
    this.leafCardTex = null;
    this.atlas = null;
    this.atlasStyle = '';

    // "taken" ring: a soft red-grey ring on the spot where a placement was
    // refused. It is drawn over the scene, fades in fast and is gone in about a
    // second. No sound, no shake, no extra pass.
    this.takenT = -1;
    const ringGeo = new THREE.RingGeometry(0.6, 1, 36);
    ringGeo.rotateX(-Math.PI / 2);
    this.takenRing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
      color: 0xb0554d, transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false, side: THREE.DoubleSide, forceSinglePass: true,
    }));
    this.takenRing.renderOrder = 20;
    this.takenRing.visible = false;
    this.takenRing.frustumCulled = false;
    this.scene.add(this.takenRing);

    // a single soft ring under the piece picked with the Style tool
    const selGeo = new THREE.RingGeometry(2.3, 2.55, 44);
    selGeo.rotateX(-Math.PI / 2);
    this.styleRing = new THREE.Mesh(selGeo, new THREE.MeshBasicMaterial({
      color: 0xffd08a, transparent: true, opacity: 0.92, depthTest: false, depthWrite: false, fog: false, side: THREE.DoubleSide, forceSinglePass: true,
    }));
    this.styleRing.renderOrder = 19;
    this.styleRing.visible = false;
    this.styleRing.frustumCulled = false;
    this.scene.add(this.styleRing);

    this.sunDirU = { value: new THREE.Vector3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z) };
    this.camPosU = { value: new THREE.Vector3() };
    // Realistic sky: one cheap dome with a horizon-to-zenith gradient. It is
    // hidden in every other style, so their flat sky stays exactly as it was.
    const skyGeo = new THREE.SphereGeometry(140, 16, 8);
    this.skyLowU = { value: new THREE.Color('#d7e2e6') };
    this.skyHighU = { value: new THREE.Color('#8fb3cc') };
    const skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uHorizon: this.skyLowU,
        uZenith: this.skyHighU,
        uSunDir: this.sunDirU,
      },
      vertexShader: 'varying vec3 vSkyDir; void main() { vSkyDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 uHorizon; uniform vec3 uZenith; uniform vec3 uSunDir; varying vec3 vSkyDir; void main() { float h = clamp(vSkyDir.y, 0.0, 1.0); vec3 c = mix(uHorizon, uZenith, smoothstep(0.0, 0.55, h));${SUN_GLOW} gl_FragColor = vec4(c, 1.0); }`,
      side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false,
    });
    this.skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.skyDome.renderOrder = 1000;
    this.skyDome.frustumCulled = false;
    this.skyDome.visible = false;
    this.scene.add(this.skyDome);

    // Every loaded tile has its own ground plane, its own small textures and
    // its own solid mesh. A change in one tile never rebuilds the others, and a
    // tile that scrolls away gives its memory back.
    this.tileViews = new Map();
    // how many tiles stay loaded around the camera: 1 means a 3 by 3 block
    this.loadRadius = 1;
    this.initRealTextures();
    this.styleUniforms = this.makeStyleUniforms();

    // one shadow catcher under the camera, big enough for the whole view
    this.shadowCatcher = new THREE.Mesh(groundGeometry(1), new THREE.ShadowMaterial({ opacity: 0.34, color: 0x0b1418 }));
    this.shadowCatcher.scale.set(3, 1, 3);
    this.shadowCatcher.position.y = 0.012;
    this.shadowCatcher.receiveShadow = true;
    this.shadowCatcher.renderOrder = 1;
    this.scene.add(this.shadowCatcher);

    this.farDirty = true;
    this.shadowDirty = true;
    this.shadowAt = null;
    this.treeLod = new WeakMap();
    this.farLod = null;
    this.fadeCam = null;
    this.leafDirty = false;
    this.grass = null;
    this.flowers = null;
    this.grassPositions = [];
    this.flowerPositions = [];
    this.builtAt = new THREE.Vector3(0, 0, 0);
    this.quality = 1;

    // Walk mode: the camera follows a body from behind, over the shoulder.
    // follow is the body object (null when building); walkCam holds the view.
    // Sizes are in studio units (1 unit = 2 m) for the 1.75 m player.
    // el > 0 looks down (camera high), el < 0 looks up (camera low).
    this.follow = null;
    this.walkCam = { yaw: Math.PI, el: 0.26, dist: 2.6, shoulder: 0.2, eyeY: 0.6, minY: 0.32 };
    this.walkElMin = -0.75;
    this.walkElMax = 1.05;
    this.playerMeshes = [];
    // Small player-only shadow map for Walk mode on Realistic walls. The main
    // 512 map stays static; this tiny map follows the body and redraws one
    // small silhouette each frame.
    this.playerShadowU = {
      map: { value: null },
      mat: { value: new THREE.Matrix4() },
      on: { value: 0 },
    };
    this.playerShadowRT = null;
    this.playerShadowCam = null;
    this.playerShadowDepthMat = null;
    this.playerShadowOn = true;
    this.playerShadowCostMs = 0;
    this._psClear = new THREE.Color();

    this.setStyle('chicago');
    this.resize();
  }

  setPlayerMeshes(meshes) {
    this.playerMeshes = meshes || [];
    // Layer 1 lets the small player shadow pass see the body alone; the main
    // camera still sees layer 0, so the body itself does not change.
    for (const m of this.playerMeshes) if (m && m.layers) m.layers.enable(1);
    this.applyShadows();
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setPixelRatio(1); // one device pixel per screen pixel
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setStyle(key) {
    key = normalizeStyleKey(key);
    this.styleKey = key;
    this.style = ART[key] || ART.chicago;
    const s = this.style;
    const scene = this.scene;
    scene.background = new THREE.Color(s.sky);
    scene.fog = new THREE.Fog(s.fog, s.fogNear, s.fogFar);
    if (this.skyDome) {
      const real = key === 'realistic';
      this.skyDome.visible = real;
      if (real) {
        this.skyDome.material.uniforms.uHorizon.value.set(s.sky);
        this.skyDome.material.uniforms.uZenith.value.set(s.skyTop || '#8fb3cc');
      }
    }
    this.hemi.color = new THREE.Color(s.ambientSky);
    this.hemi.groundColor = new THREE.Color(s.ambientGround);
    this.hemi.intensity = s.ambientI;
    this.sun.color = new THREE.Color(s.sun);
    this.sun.intensity = s.sunI;
    this.updateStyleUniforms();
    // every loaded tile is drawn again in the new style
    this.dirty = true;
    const soft = key === 'chicago' || key === 'greywater' || key === 'realistic';
    this.shadowCatcher.material.opacity = key === 'realistic' ? 0.2 : soft ? 0.3 : 0;
    this.shadowCatcher.visible = soft;
    this.fill.color = new THREE.Color(s.ambientSky);
    this.fill.intensity = key === 'chicago' || key === 'greywater' ? 0.16 : key === 'realistic' ? 0.36 : 0.25;
    // the far tree pictures and mesh belong to one art style
    if (this.farMesh) {
      this.scene.remove(this.farMesh);
      this.farMesh.geometry.dispose();
      this.farMesh.material.dispose();
      this.farMesh = null;
    }
    if (this.atlas) { this.atlas.dispose(); this.atlas = null; this.atlasStyle = ''; }
    if (this.leafMesh) {
      this.scene.remove(this.leafMesh);
      this.leafMesh.geometry.dispose();
      this.leafMesh.material.dispose();
      this.leafMesh = null;
    }
    this.treeLod = new WeakMap();
    this.fadeCam = null;
    this.farLod = null;
    this.leafDirty = false;
    this.applyShadows();
    this.dirty = true;
    this.styleVersion = (this.styleVersion || 0) + 1;
  }

  styleIndex(key) {
    const k = key || this.styleKey;
    return k === 'greywater' || k === 'chicago' ? 0
      : k === 'cartoon' ? 1
      : k === 'pixel' || k === 'minecraft' ? 2
      : k === 'paper' ? 3
      : k === 'lowpoly' ? 4
      : k === 'neon' ? 5
      : k === 'clay' ? 6
      : k === 'realistic' ? 7
      : k === 'lego' ? 8
      : k === 'anime' ? 9 : 0;
  }

  // Six small photo tiles for the Realistic look only: brick, greystone,
  // asphalt, sidewalk, grass and shingles. They live under studio/textures/
  // and load once when the page opens. The first frame, and any failed file,
  // keeps the old flat procedural look.
  initRealTextures() {
    const blank = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1, THREE.RGBAFormat);
    blank.needsUpdate = true;
    this.realTexU = {
      uTexBrick: { value: blank }, uTexGreystone: { value: blank },
      uTexAsphalt: { value: blank }, uTexSidewalk: { value: blank },
      uTexGrass: { value: blank }, uTexShingles: { value: blank },
      uTexBungalow: { value: blank }, uTexLeaf: { value: blank }, uTexBark: { value: blank },
      uTexOn: { value: 0 }, uTreeTexOn: { value: 0 },
    };
    const files = {
      uTexBrick: 'brick', uTexGreystone: 'greystone', uTexAsphalt: 'asphalt',
      uTexSidewalk: 'sidewalk', uTexGrass: 'grass', uTexShingles: 'shingles',
      uTexBungalow: 'bungalow',
    };
    const treeFiles = { uTexLeaf: 'leaf', uTexBark: 'bark' };
    const loader = new THREE.TextureLoader();
    const maxAniso = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
    const startLoad = (key, file, done) => {
      loader.load(new URL('./textures/' + file + '.jpg', import.meta.url).href, (tex) => {
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.generateMipmaps = true;
        tex.anisotropy = maxAniso;
        tex.needsUpdate = true;
        this.realTexU[key].value = tex;
        if (key === 'uTexLeaf') {
          if (this.leafCardTex) { this.leafCardTex.dispose(); this.leafCardTex = null; }
          if (this.atlas) { this.atlas.dispose(); this.atlas = null; this.atlasStyle = ''; }
          if (this.styleKey === 'realistic' && this.farMesh) this.farMesh.material.uniforms.uTex.value = this.treeAtlas();
          this.farDirty = true;
        }
        done();
      }, undefined, () => { /* a missing file keeps the flat fallback */ });
    };
    const keys = Object.keys(files);
    let loaded = 0;
    for (const key of keys) startLoad(key, files[key], () => { loaded++; if (loaded === keys.length) this.realTexU.uTexOn.value = 1; });
    const treeKeys = Object.keys(treeFiles);
    let treeLoaded = 0;
    for (const key of treeKeys) startLoad(key, treeFiles[key], () => { treeLoaded++; if (treeLoaded === treeKeys.length) this.realTexU.uTreeTexOn.value = 1; });
  }

  // Fresh uniform values for one tile, so each tile can draw in its own look.
  makeStyleUniformValues(styleKey) {
    const s = ART[styleKey] || ART.chicago;
    const u = {
      uShadeOn: { value: 0 },
      uShadowCol: { value: new THREE.Color('#a89b86') },
      uN: { value: N },
      uStyle: { value: 0 },
      uTime: { value: 0 },
      uWet: { value: 0.5 },
      g1: { value: new THREE.Color('#59664f') },
      g2: { value: new THREE.Color('#3d4348') },
      g3: { value: new THREE.Color('#5b6165') },
      g4: { value: new THREE.Color('#4a3f33') },
      g5: { value: new THREE.Color('#2e3d45') },
      g6: { value: new THREE.Color('#4e6338') },
      uTexAsphalt: this.realTexU.uTexAsphalt,
      uTexSidewalk: this.realTexU.uTexSidewalk,
      uTexGrass: this.realTexU.uTexGrass,
      uTexOn: this.realTexU.uTexOn,
      uFogColor: { value: new THREE.Color(s.fog) },
      uFogNear: { value: s.fogNear },
      uFogFar: { value: s.fogFar },
      uSunDir: this.sunDirU,
      uCamPos: this.camPosU,
      uHorizon: this.skyLowU,
      uZenith: this.skyHighU,
    };
    this.applyStyleUniformValues(u, styleKey);
    return u;
  }

  applyStyleUniformValues(u, styleKey) {
    const s = ART[styleKey] || ART.chicago;
    u.uStyle.value = this.styleIndex(styleKey);
    u.uShadeOn.value = s.paper ? 1 : s.lowpoly ? 0.85 : s.clay ? 0.7 : s.realistic ? 1 : 0;
    if (s.realistic) u.uShadowCol.value.set('#262b24');
    else if (s.paperShadow || s.lowShadow || s.clayShadow) u.uShadowCol.value.set(s.paperShadow || s.lowShadow || s.clayShadow);
    u.uWet.value = s.wet;
    // fog and sky follow the map default so tile edges blend into one scene
    u.uFogColor.value.set(this.style.fog);
    u.uFogNear.value = this.style.fogNear;
    u.uFogFar.value = this.style.fogFar;
    ['g1', 'g2', 'g3', 'g4', 'g5', 'g6'].forEach((k, i) => {
      u[k].value.set(styleColour(s.ground[i + 1], styleKey));
    });
  }

  makeStyleUniforms() {
    return this.makeStyleUniformValues(this.styleKey);
  }

  updateStyleUniforms() {
    this.applyStyleUniformValues(this.styleUniforms, this.styleKey);
  }

  applyShadows() {
    // one shadow light: Chicago, Realistic and the old Greywater look only
    const on = this.shadows && (this.styleKey === 'greywater' || this.styleKey === 'chicago' || this.styleKey === 'realistic');
    this.sun.castShadow = on;
    this.renderer.shadowMap.enabled = on;
    for (const tv of this.tileViews.values()) {
      for (const mesh of tv.solids || []) {
        mesh.castShadow = on;
        mesh.receiveShadow = on;
      }
    }
    for (const m of this.playerMeshes) {
      if (m && m.material) {
        // Realistic uses a static shadow map that only redraws every few steps;
        // a moving body in it would leave a frozen shadow, so the body never
        // casts into the static map. Ground shadows are baked separately.
        m.castShadow = on && this.styleKey !== 'realistic';
        m.receiveShadow = false;
        m.material.needsUpdate = true;
      }
    }
    // Static Realistic shadows redraw once after a shadow, style or tile change.
    this.shadowDirty = true;
    if (on) this.renderer.shadowMap.needsUpdate = true;
  }

  toggleShadows() {
    this.shadows = !this.shadows;
    this.applyShadows();
    return this.shadows;
  }

  // Tiny player-only shadow pass for Walk mode on Realistic walls. It draws
  // only the body (layer 1) into a 256 x 256 packed-depth target with the same
  // sun direction. The main 512 shadow map is not touched. Wall fragments
  // sample this map and darken inside the small box around the body.
  renderPlayerShadow() {
    const u = this.playerShadowU;
    if (!this.playerShadowOn || this.styleKey !== 'realistic' || !this.shadows || !this.follow) {
      u.on.value = 0;
      return;
    }
    if (!this.playerShadowRT) {
      this.playerShadowRT = new THREE.WebGLRenderTarget(256, 256, {
        minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
        format: THREE.RGBAFormat, type: THREE.UnsignedByteType,
        depthBuffer: true, stencilBuffer: false, generateMipmaps: false,
      });
      this.playerShadowCam = new THREE.OrthographicCamera(-3, 3, 3, -3, 0.2, 12);
      this.playerShadowCam.layers.set(1);
      this.playerShadowDepthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
      u.map.value = this.playerShadowRT.texture;
    }
    const t0 = performance.now();
    const p = this.follow.pos || this.target;
    const py = p.y || 0;
    const cx = p.x, cy = py + 0.45, cz = p.z;
    const cam = this.playerShadowCam;
    cam.position.set(cx + SUN_DIR.x * 5, cy + SUN_DIR.y * 5, cz + SUN_DIR.z * 5);
    cam.lookAt(cx, cy, cz);
    cam.updateMatrixWorld(true);
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    cam.updateProjectionMatrix();
    const m = u.mat.value;
    m.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    m.multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    const renderer = this.renderer;
    const prevRT = renderer.getRenderTarget();
    const prevOverride = this.scene.overrideMaterial;
    const prevAuto = renderer.shadowMap.autoUpdate;
    const prevNeeds = renderer.shadowMap.needsUpdate;
    renderer.getClearColor(this._psClear);
    const prevAlpha = renderer.getClearAlpha();
    this.scene.overrideMaterial = this.playerShadowDepthMat;
    renderer.setRenderTarget(this.playerShadowRT);
    renderer.setClearColor(0xffffff, 1);
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = false;
    renderer.render(this.scene, cam);
    renderer.setRenderTarget(prevRT);
    renderer.setClearColor(this._psClear, prevAlpha);
    this.scene.overrideMaterial = prevOverride;
    renderer.shadowMap.autoUpdate = prevAuto;
    renderer.shadowMap.needsUpdate = prevNeeds;
    u.on.value = 1;
    this.playerShadowCostMs = performance.now() - t0;
  }

  // ---- solids ------------------------------------------------------------
  geometryFrom(pos, nor, col, idx, sway, paperUv, realMats, light) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('sway', new THREE.Float32BufferAttribute(sway || new Array(pos.length / 3).fill(0), 1));
    if (paperUv && paperUv.length) g.setAttribute('aPaper', new THREE.Float32BufferAttribute(paperUv, 4));
    if (realMats && realMats.length) g.setAttribute('aReal', new THREE.Float32BufferAttribute(realMats, 1));
    if (light) {
      const n = pos.length / 3;
      const arr = light.length === n ? light : new Array(n).fill(0);
      g.setAttribute('aLight', new THREE.Float32BufferAttribute(arr, 1));
    }
    g.setIndex(new THREE.Uint32BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    return g;
  }

  // Every leaf of every tree moves in the same pass on the graphics chip.
  windPatch(mat) {
    const wind = this.windUniform;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWind = wind;
      shader.vertexShader = 'uniform float uWind;\nattribute float sway;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  if (sway > 0.0) {
    float ph = position.x * 0.45 + position.z * 0.32;
    transformed.x += sin(uWind * 1.35 + ph) * sway;
    transformed.z += cos(uWind * 1.05 + ph * 1.3) * sway * 0.6;
  }`,
      );
    };
    mat.customProgramCacheKey = () => 'wind';
    return mat;
  }

  // Paper: one flat tone per face, no lighting at all, and a thin light line
  // along the cut edge of every piece. The line is 5 cm wide in the world and
  // it is the same shader pass, so it costs a few sums per pixel.
  paperPatch(mat, styleDef) {
    const wind = this.windUniform;
    const sd = styleDef || this.style;
    const edgeCol = new THREE.Color(sd.paperEdge || '#f8f3e8');
    const edgeW = sd.paperEdgeWidth || 0.05;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWind = wind;
      shader.uniforms.uEdgeCol = { value: edgeCol };
      shader.uniforms.uEdgeW = { value: edgeW };
      shader.vertexShader = 'uniform float uWind;\nattribute float sway;\nattribute vec4 aPaper;\nvarying vec4 vPaper;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  vPaper = aPaper;
  if (sway > 0.0) {
    float ph = position.x * 0.45 + position.z * 0.32;
    transformed.x += sin(uWind * 1.35 + ph) * sway;
    transformed.z += cos(uWind * 1.05 + ph * 1.3) * sway * 0.6;
  }`,
      );
      shader.fragmentShader = 'uniform vec3 uEdgeCol;\nuniform float uEdgeW;\nvarying vec4 vPaper;\n' + shader.fragmentShader.replace(
        '#include <fog_fragment>',
        `float paperDist = min(min(vPaper.x, vPaper.z - vPaper.x), min(vPaper.y, vPaper.w - vPaper.y));
  gl_FragColor.rgb = mix(uEdgeCol, gl_FragColor.rgb, smoothstep(uEdgeW * 0.4, uEdgeW, paperDist));
  #include <fog_fragment>`,
      );
    };
    mat.customProgramCacheKey = () => 'paperCard';
    return mat;
  }

  // Neon: a thin bright rim on every silhouette, so a dark shape still reads
  // against the sky, and a warm lift on the top faces, like lamp light. Both
  // are a few sums per pixel in the same pass.
  neonPatch(mat, styleDef) {
    const wind = this.windUniform;
    const sd = styleDef || this.style;
    const rimCol = new THREE.Color(sd.neonRim || '#8fd8ff');
    const topCol = new THREE.Color(sd.neonTop || '#ffcf8a');
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWind = wind;
      shader.uniforms.uRimCol = { value: rimCol };
      shader.uniforms.uTopCol = { value: topCol };
      shader.vertexShader = 'uniform float uWind;\nattribute float sway;\nvarying vec3 vN;\nvarying vec3 vV;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  vN = normalize(normalMatrix * normal);
  vV = -(modelViewMatrix * vec4(transformed, 1.0)).xyz;
  if (sway > 0.0) {
    float ph = position.x * 0.45 + position.z * 0.32;
    transformed.x += sin(uWind * 1.35 + ph) * sway;
    transformed.z += cos(uWind * 1.05 + ph * 1.3) * sway * 0.6;
  }`,
      );
      shader.fragmentShader = 'uniform vec3 uRimCol;\nuniform vec3 uTopCol;\nvarying vec3 vN;\nvarying vec3 vV;\n' + shader.fragmentShader.replace(
        '#include <fog_fragment>',
        `float rim = pow(1.0 - clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0), 4.5);
  float top = pow(clamp(normalize(vN).y, 0.0, 1.0), 2.2);
  gl_FragColor.rgb += uRimCol * rim * 0.75 + uTopCol * top * 0.14;
  #include <fog_fragment>`,
      );
    };
    mat.customProgramCacheKey = () => 'neonRim';
    return mat;
  }

  // Clay: matte Lambert light with smooth normals, a soft noise for thumb
  // lumps, and darker creases where a piece sits near the ground or faces down.
  // All of it is a few sums per pixel in the same pass, no extra cost per frame.
  clayPatch(mat) {
    const wind = this.windUniform;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWind = wind;
      shader.vertexShader = 'uniform float uWind;\nattribute float sway;\nvarying vec3 vWPos;\nvarying vec3 vWN;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  if (sway > 0.0) {
    float ph = position.x * 0.45 + position.z * 0.32;
    transformed.x += sin(uWind * 1.35 + ph) * sway;
    transformed.z += cos(uWind * 1.05 + ph * 1.3) * sway * 0.6;
  }
  vWN = normalize(normalMatrix * normal);
  vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
      shader.fragmentShader = `varying vec3 vWPos;
varying vec3 vWN;
float cHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float cNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(cHash(i), cHash(i + vec2(1.0, 0.0)), f.x), mix(cHash(i + vec2(0.0, 1.0)), cHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
` + shader.fragmentShader.replace(
        '#include <fog_fragment>',
        `float lump = cNoise(vWPos.xz * 1.7 + vWPos.y * 1.3) * 0.6 + cNoise(vWPos.xz * 4.4 - vWPos.y * 2.6) * 0.4;
  vec3 cN = normalize(vWN);
  float crease = (1.0 - smoothstep(0.0, 0.4, vWPos.y)) * 0.17 + clamp(-cN.y, 0.0, 1.0) * 0.24;
  gl_FragColor.rgb *= (0.94 + lump * 0.12) * (1.0 - crease);
  #include <fog_fragment>`,
      );
    };
    mat.customProgramCacheKey = () => 'clayMatte';
    return mat;
  }

  // Lego bricks: smooth molded faces with flush brick seams and mixed bright
  // brick colours on upright faces. Round studs sit only on flat top faces.
  // No round shapes are drawn on walls, so no brick reads as a hole.
  legoPatch(mat) {
    const wind = this.windUniform;
    const palette = LEGO_BRICK_COLORS.map((h) => new THREE.Color(h));
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWind = wind;
      shader.uniforms.uLego = { value: palette };
      shader.vertexShader = 'uniform float uWind;\nattribute float sway;\nvarying vec3 vWPos;\nvarying vec3 vWN;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  if (sway > 0.0) {
    float ph = position.x * 0.45 + position.z * 0.32;
    transformed.x += sin(uWind * 1.35 + ph) * sway;
    transformed.z += cos(uWind * 1.05 + ph * 1.3) * sway * 0.6;
  }
  vWN = normalize(mat3(modelMatrix) * normal);
  vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
      shader.fragmentShader = `varying vec3 vWPos;
varying vec3 vWN;
uniform vec3 uLego[8];
float legoHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec3 legoBrick(float h) {
  if (h < 0.125) return uLego[0];
  if (h < 0.250) return uLego[1];
  if (h < 0.375) return uLego[2];
  if (h < 0.500) return uLego[3];
  if (h < 0.625) return uLego[4];
  if (h < 0.750) return uLego[5];
  if (h < 0.875) return uLego[6];
  return uLego[7];
}
` + shader.fragmentShader.replace(
        '#include <fog_fragment>',
        `vec3 lN = normalize(vWN);
  vec3 lBase = gl_FragColor.rgb;
  if (lN.y > 0.78) {
    // flat laid-down face: round studs stand up on the top surface
    vec2 sp = fract(vWPos.xz / 0.34) - 0.5;
    float sd = length(sp);
    float stud = 1.0 - smoothstep(0.14, 0.18, sd);
    float ring = smoothstep(0.15, 0.19, sd) * (1.0 - smoothstep(0.24, 0.29, sd));
    vec3 top = lBase * 0.94;
    top *= 1.0 - ring * 0.34;
    top += vec3(0.16) * stud;
    top += vec3(0.06) * stud * smoothstep(0.06, 0.0, sd);
    gl_FragColor.rgb = top;
  } else if (lN.y < -0.78) {
    gl_FragColor.rgb = lBase * 0.72;
  } else {
    // upright or sloped face: smooth plastic, flush straight seams only.
    vec2 bp = vec2(abs(lN.x) > abs(lN.z) ? vWPos.z : vWPos.x, vWPos.y);
    vec2 bs = vec2(0.52, 0.26);
    float row = floor(bp.y / bs.y + 0.0001);
    float ox = mod(row, 2.0) * 0.5;
    vec2 bf = fract(vec2(bp.x / bs.x + ox, bp.y / bs.y));
    vec2 bc = vec2(floor(bp.x / bs.x + ox), row);
    float seam = max(
      1.0 - smoothstep(0.0, 0.045, min(bf.x, 1.0 - bf.x)),
      1.0 - smoothstep(0.0, 0.085, min(bf.y, 1.0 - bf.y))
    );
    float bl = dot(lBase, vec3(0.299, 0.587, 0.114));
    vec3 wall = lBase;
    bool leafGreen = lBase.g > lBase.r * 1.18 && lBase.g > lBase.b * 1.05;
    if (bl > 0.30 && !leafGreen) {
      // bright wall and trim bricks pull from the mixed brick box, per brick
      float h = legoHash(bc + vec2(17.0, 3.0));
      wall = legoBrick(h);
      wall *= 0.98 + (1.0 - smoothstep(0.0, 0.16, bf.y)) * 0.05;
    }
    wall *= 1.0 - seam * 0.20;
    if (lN.y > 0.30) wall *= 1.05;
    gl_FragColor.rgb = wall;
  }
  #include <fog_fragment>`,
      );
    };
    mat.customProgramCacheKey = () => 'legoBrickBox';
    return mat;
  }

  // Anime: clean flat colour with one cel shadow step and a crisp pale top.
  animePatch(mat) {
    const wind = this.windUniform;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWind = wind;
      shader.vertexShader = 'uniform float uWind;\nattribute float sway;\nvarying vec3 vAN;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  if (sway > 0.0) {
    float ph = position.x * 0.45 + position.z * 0.32;
    transformed.x += sin(uWind * 1.35 + ph) * sway;
    transformed.z += cos(uWind * 1.05 + ph * 1.3) * sway * 0.6;
  }
  vAN = normalize(mat3(modelMatrix) * normal);`,
      );
      shader.fragmentShader = `varying vec3 vAN;
` + shader.fragmentShader.replace(
        '#include <fog_fragment>',
        `vec3 aN = normalize(vAN);
  float ndl = dot(aN, normalize(vec3(-0.35, 0.82, 0.45)));
  float lit = smoothstep(-0.06, 0.10, ndl);
  gl_FragColor.rgb *= mix(vec3(0.74, 0.80, 0.93), vec3(1.0), lit);
  gl_FragColor.rgb += vec3(0.025) * smoothstep(0.75, 0.95, aN.y);
  #include <fog_fragment>`,
      );
    };
    mat.customProgramCacheKey = () => 'animeCel';
    return mat;
  }

  // Minecraft blocks: a 0.25-unit pixel pattern with hard pixel lines and a
  // small stepped tone change on every face, then posterized to block colours.
  minecraftPatch(mat) {
    const wind = this.windUniform;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWind = wind;
      shader.vertexShader = 'uniform float uWind;\nattribute float sway;\nvarying vec3 vWPos;\nvarying vec3 vWN;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  if (sway > 0.0) {
    float ph = position.x * 0.45 + position.z * 0.32;
    transformed.x += sin(uWind * 1.35 + ph) * sway;
    transformed.z += cos(uWind * 1.05 + ph * 1.3) * sway * 0.6;
  }
  vWN = normalize(mat3(modelMatrix) * normal);
  vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
      shader.fragmentShader = `varying vec3 vWPos;
varying vec3 vWN;
` + shader.fragmentShader.replace(
        '#include <fog_fragment>',
        `vec3 mN = normalize(vWN);
  vec2 muv;
  if (abs(mN.x) > 0.5) muv = vec2(vWPos.z, vWPos.y);
  else if (abs(mN.z) > 0.5) muv = vec2(vWPos.x, vWPos.y);
  else muv = vWPos.xz;
  vec2 mcell = floor(muv / 0.25);
  vec2 mf = fract(muv / 0.25);
  float mh = fract(sin(dot(mcell, vec2(12.9898, 78.233))) * 43758.5453);
  gl_FragColor.rgb *= 0.84 + floor(mh * 4.0) * 0.055;
  float mg = max(step(0.9, mf.x), step(0.9, mf.y)) * 0.13;
  gl_FragColor.rgb *= 1.0 - mg;
  gl_FragColor.rgb = floor(gl_FragColor.rgb * 5.0 + 0.5) / 5.0;
  #include <fog_fragment>`,
      );
    };
    mat.customProgramCacheKey = () => 'minecraftPixel';
    return mat;
  }

  // Realistic: small photo tiles on walls (brick or greystone by house type),
  // roof slopes (shingles) and ground; a darker damp strip at the foot of
  // walls; and a soft top lift under daylight Lambert. The surface tag aReal
  // picks the photo. Before the photos load the old painted courses draw.
  realisticPatch(mat) {
    const wind = this.windUniform;
    const rt = this.realTexU;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWind = wind;
      shader.uniforms.uTexBrick = rt.uTexBrick;
      shader.uniforms.uTexGreystone = rt.uTexGreystone;
      shader.uniforms.uTexShingles = rt.uTexShingles;
      shader.uniforms.uTexBungalow = rt.uTexBungalow;
      shader.uniforms.uTexGrass = rt.uTexGrass;
      shader.uniforms.uTexLeaf = rt.uTexLeaf;
      shader.uniforms.uTexBark = rt.uTexBark;
      shader.uniforms.uTexOn = rt.uTexOn;
      shader.uniforms.uTreeTexOn = rt.uTreeTexOn;
      shader.uniforms.uPlayerShadowMap = this.playerShadowU.map;
      shader.uniforms.uPlayerShadowMat = this.playerShadowU.mat;
      shader.uniforms.uPlayerShadowOn = this.playerShadowU.on;
      shader.uniforms.uSunDir = this.sunDirU;
      shader.uniforms.uCamPos = this.camPosU;
      shader.uniforms.uHorizon = this.skyLowU;
      shader.uniforms.uZenith = this.skyHighU;
      const glassBlock = `  if (glass && ra < 0.5) {
    // sky-dome reflection on window glass, with a small sun glint that
    // follows SUN_DIR and the camera view. Base glass stays faintly visible.
    vec3 Vv = uCamPos - vWPos;
    vec3 V = Vv * inversesqrt(max(dot(Vv, Vv), 1e-4));
    vec2 rip = vec2(sin(vWPos.y * 4.0 + vWPos.z * 2.5), sin(vWPos.x * 3.5 + vWPos.y * 2.0)) * 0.035;
    vec3 Ng = rN + vec3(rip.x, rip.y, rip.x * 0.5);
    Ng *= inversesqrt(dot(Ng, Ng));
    vec3 R = reflect(-V, Ng);
    vec3 S = uSunDir;
    float down = clamp(-R.y * 1.6, 0.0, 1.0);
    vec3 sky = skyDome(R.y);
    sky = mix(sky, vec3(0.20, 0.23, 0.24), down);
    float ndv = clamp(dot(V, rN), 0.0, 1.0);
    float fres = 1.0 - ndv;
    vec2 rh = R.xz / max(length(R.xz), 1e-4);
    vec2 sh = S.xz / max(length(S.xz), 1e-4);
    float sunFace = max(dot(rh, sh), 0.0);
    float refl = mix(0.20, 0.58, fres * fres) * mix(1.0, 0.45, down);
    refl *= 0.72 + 0.28 * sunFace;
    float gu = abs(rN.x) > abs(rN.z) ? vWPos.z : vWPos.x;
    float fold = 0.5 + 0.5 * sin(gu * 26.0 + sin(vWPos.y * 3.0) * 1.4);
    vec3 behind = rBase * (0.86 + 0.14 * fold);
    gl_FragColor.rgb = mix(behind, sky, refl);
    float sd = max(dot(R, S), 0.0);
    float s2 = sd * sd;
    float s4 = s2 * s2;
    float s8 = s4 * s4;
    float s16 = s8 * s8;
    float s32 = s16 * s16;
    float s64 = s32 * s32;
    float s128 = s64 * s64;
    float s256 = s128 * s128;
    float s512 = s256 * s256;
    float glint = s512 * s256 * s64;
    gl_FragColor.rgb += vec3(1.0, 0.95, 0.82) * glint * (0.45 + 0.35 * fres);
  }`;
      shader.vertexShader = 'uniform float uWind;\nattribute float sway;\nattribute float aReal;\nattribute float aLight;\nvarying float vReal;\nvarying float vSway;\nvarying float vLight;\nvarying vec3 vWPos;\nvarying vec3 vWN;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  vReal = aReal;
  vSway = sway;
  vLight = aLight;
  if (sway > 0.0 && (aReal < 0.5 || (aReal > 8.5 && aReal < 9.5))) {
    float ph = position.x * 0.45 + position.z * 0.32;
    transformed.x += sin(uWind * 1.35 + ph) * sway;
    transformed.z += cos(uWind * 1.05 + ph * 1.3) * sway * 0.6;
  }
  vWN = normalize(mat3(modelMatrix) * normal);
  vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
      shader.fragmentShader = `varying vec3 vWPos;\nvarying vec3 vWN;\nvarying float vReal;\nvarying float vSway;\nvarying float vLight;
uniform sampler2D uTexBrick;
uniform sampler2D uTexGreystone;
uniform sampler2D uTexShingles;
uniform sampler2D uTexBungalow;
uniform sampler2D uTexGrass;
uniform sampler2D uTexLeaf;
uniform sampler2D uTexBark;
uniform float uTexOn;
uniform float uTreeTexOn;
uniform sampler2D uPlayerShadowMap;
uniform mat4 uPlayerShadowMat;
uniform float uPlayerShadowOn;
uniform vec3 uSunDir;
uniform vec3 uCamPos;
${SKY_COMMON}
${HAZE_COMMON}
` + shader.fragmentShader.replace(
        '#include <fog_fragment>',
        `vec3 rN = normalize(vWN);
  vec3 rBase = gl_FragColor.rgb;
  float ra = abs(rN.y);
  float surf = floor(vReal + 0.05);
  bool brickWall = surf > 0.5 && surf < 1.5;
  bool stoneWall = surf > 1.5 && surf < 2.5;
  bool shingleRoof = surf > 2.5 && surf < 3.5;
  bool facade = surf > 4.5 && surf < 5.5;
  bool glass = surf > 6.5 && surf < 7.5;
  bool brickSmall = surf > 7.5 && surf < 8.5;
  bool leafSurf = surf > 8.5 && surf < 9.5;
  bool barkSurf = surf > 9.5 && surf < 10.5;
  if (leafSurf) {
    if (uTreeTexOn > 0.5) {
      // generated leaf tile: one linear world projection, so it wraps every
      // face without an axis switch or seam; one texture read
      vec2 luv = vec2(vWPos.x + vWPos.z * 0.37, vWPos.y + (vWPos.x - vWPos.z) * 0.31);
      vec3 lp = texture2D(uTexLeaf, luv / 2.4).rgb;
      gl_FragColor.rgb *= min(1.16, 0.52 + lp.g * 1.20);
    } else {
      float lh = sin(vWPos.x * 9.0 + vWPos.z * 7.0 + vWPos.y * 11.0);
      gl_FragColor.rgb *= 0.92 + (lh * 0.5 + 0.5) * 0.14;
    }
  } else if (barkSurf) {
    if (uTreeTexOn > 0.5) {
      vec2 buv;
      if (abs(rN.y) > 0.8) buv = vWPos.xz;
      else if (abs(rN.x) > abs(rN.z)) buv = vec2(vWPos.z, vWPos.y);
      else buv = vec2(vWPos.x, vWPos.y);
      vec3 bp = texture2D(uTexBark, vec2(buv.x / 0.55, buv.y / 0.95)).rgb;
      gl_FragColor.rgb *= clamp(bp / vec3(0.38, 0.335, 0.281), 0.58, 1.40);
    } else {
      float bk = sin(vWPos.x * 17.0 + vWPos.z * 13.0 + sin(vWPos.y * 3.0) * 2.0);
      gl_FragColor.rgb *= 0.88 + (bk * 0.5 + 0.5) * 0.16;
    }
  } else if (uTexOn > 0.5) {
    if (facade) {
      // photo facade: U in vSway, V in the fraction of vReal (5.0..5.9);
      // keep the scene light factor so shadows and sun still land on it
      vec2 fuv = vec2(vSway, fract(vReal + 0.05) / 0.9);
      vec3 ph = texture2D(uTexBungalow, fuv).rgb;
      float light = clamp(dot(rBase, vec3(0.299, 0.587, 0.114)) / dot(vec3(0.604, 0.310, 0.212), vec3(0.299, 0.587, 0.114)), 0.35, 1.6);
      gl_FragColor.rgb = ph * light;
    } else if (brickWall || stoneWall || brickSmall) {
      vec2 wallUV = vec2(abs(rN.x) > abs(rN.z) ? vWPos.z : vWPos.x, vWPos.y);
      if (brickWall || brickSmall) {
        vec3 ph = texture2D(uTexBrick, wallUV / (brickSmall ? 0.78 : 1.55)).rgb;
        gl_FragColor.rgb *= clamp(ph / vec3(0.667, 0.520, 0.426), 0.45, 1.75);
      } else {
        vec3 ph = texture2D(uTexGreystone, wallUV / 1.85).rgb;
        gl_FragColor.rgb *= clamp(ph / vec3(0.773, 0.761, 0.731), 0.55, 1.55);
      }
    } else if (shingleRoof) {
      vec2 rf = vec2(abs(rN.x) > abs(rN.z) ? vWPos.z : vWPos.x, vWPos.y / max(0.55, abs(rN.y)));
      vec3 ph = texture2D(uTexShingles, rf / 1.25).rgb;
      gl_FragColor.rgb *= clamp(ph / vec3(0.427, 0.407, 0.368), 0.45, 1.65);
    }
  } else if (brickWall || stoneWall || shingleRoof || facade || brickSmall) {
    // fallback before the photos load: painted courses and shingle tabs
    if (brickWall || stoneWall || facade || brickSmall) {
      float rLum = dot(rBase, vec3(0.299, 0.587, 0.114));
      if (rLum > 0.18) {
        vec2 bp = vec2(abs(rN.x) > abs(rN.z) ? vWPos.z : vWPos.x, vWPos.y);
        float row = floor(bp.y / 0.26);
        bp.x += mod(row, 2.0) * 0.26;
        vec2 bf = fract(bp / vec2(0.52, 0.26));
        float my = 1.0 - smoothstep(0.0, 0.06, min(bf.y, 1.0 - bf.y));
        float mx2 = 1.0 - smoothstep(0.0, 0.04, min(bf.x, 1.0 - bf.x));
        float bh = fract(sin(dot(vec2(floor(bp.x / 0.52), row), vec2(12.9, 78.2))) * 43758.5453);
        gl_FragColor.rgb *= (0.91 + bh * 0.15) * (1.0 - max(my, mx2) * 0.22);
      }
    } else {
      vec2 rf = vec2(abs(rN.x) > abs(rN.z) ? vWPos.z : vWPos.x, vWPos.y / max(0.55, abs(rN.y)));
      float srow = floor(rf.y / 0.16 + 0.001);
      float soff = mod(srow, 2.0) * 0.16;
      vec2 sf = fract(vec2(rf.x / 0.30 + soff, rf.y / 0.16));
      float edge = 1.0 - smoothstep(0.0, 0.10, sf.y);
      float cut = 1.0 - smoothstep(0.0, 0.05, min(sf.x, 1.0 - sf.x));
      float sh = fract(sin(dot(vec2(floor(rf.x / 0.30 + soff), srow), vec2(12.9898, 78.233))) * 43758.5453);
      gl_FragColor.rgb *= (0.90 + sh * 0.16) * (1.0 - max(edge * 0.28, cut * 0.18));
    }
  }
  // window glass reflection (sky, sun glint, view angle), no extra pass.
${glassBlock}
  // Baked corner light: a face toward the sun is lighter, the foot of a wall
  // is darker than the top, and a corner or recess is darker than a flat wall.
  // A tile with no bake keeps the pass 3 painted damp and contact bands.
  float baked = step(0.001, vLight);
  if (baked > 0.5) {
    gl_FragColor.rgb *= vLight;
  } else if (ra < 0.24 && !glass) {
    float damp = clamp(1.0 - vWPos.y / 0.42, 0.0, 1.0);
    damp = damp * damp * (0.78 + 0.22 * sin(vWPos.x * 5.3 + vWPos.z * 4.1));
    gl_FragColor.rgb *= 1.0 - damp * 0.34;
    gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * vec3(0.84, 0.82, 0.73), damp * 0.60);
    float contact = 1.0 - smoothstep(0.0, 0.11, vWPos.y);
    gl_FragColor.rgb *= 1.0 - contact * 0.26;
  }
  gl_FragColor.rgb *= 0.97 + clamp(rN.y, 0.0, 1.0) * 0.055;
  if (uPlayerShadowOn > 0.5) {
    vec4 psc = uPlayerShadowMat * vec4(vWPos, 1.0);
    if (psc.x > 0.002 && psc.x < 0.998 && psc.y > 0.002 && psc.y < 0.998 && psc.z > 0.0 && psc.z < 1.0) {
      vec4 pt = texture2D(uPlayerShadowMap, psc.xy);
      float pd = dot(pt, vec4(0.99609375, 0.0038909912, 0.0000151982, 0.0000000596));
      float sh = 1.0 - step(psc.z - 0.002, pd);
      vec2 pe = min(psc.xy, 1.0 - psc.xy);
      sh *= smoothstep(0.0, 0.12, min(pe.x, pe.y));
      sh *= 1.0 - smoothstep(0.12, 0.45, abs(rN.y));
      gl_FragColor.rgb *= 1.0 - sh * 0.36;
    }
  }
  gl_FragColor.rgb = applyHaze(gl_FragColor.rgb, vWPos);`,
      );
    };
    mat.fog = false;
    mat.customProgramCacheKey = () => 'realisticPhotoMasonry';
    return mat;
  }

  solidMaterialFor(key) {
    if (this.solidMats.has(key)) return this.solidMats.get(key);
    const s = ART[key] || ART.chicago;
    let mat;
    if (s.clay) mat = this.clayPatch(new THREE.MeshLambertMaterial({ vertexColors: true }));
    else if (s.paper) mat = this.paperPatch(new THREE.MeshBasicMaterial({ vertexColors: true, fog: true }), s);
    else if (s.neon) mat = this.neonPatch(new THREE.MeshBasicMaterial({ vertexColors: true, fog: true }), s);
    // low-poly: one sun, flat shading, so every triangle is one flat tone and
    // no face is smooth. Lambert has no shine at all.
    else if (s.lowpoly) mat = this.windPatch(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    else if (s.lego) mat = this.legoPatch(new THREE.MeshLambertMaterial({ vertexColors: true }));
    else if (s.minecraft) mat = this.minecraftPatch(new THREE.MeshBasicMaterial({ vertexColors: true, fog: true }));
    else if (s.realistic) mat = this.realisticPatch(new THREE.MeshLambertMaterial({ vertexColors: true }));
    else if (s.anime) mat = this.animePatch(new THREE.MeshBasicMaterial({ vertexColors: true, fog: true }));
    else if (s.flat || s.blocky) mat = this.windPatch(new THREE.MeshBasicMaterial({ vertexColors: true, fog: true }));
    else mat = this.windPatch(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: false }));
    this.solidMats.set(key, mat);
    return mat;
  }

  outlineMaterialFor(key) {
    if (this.outlineMats.has(key)) return this.outlineMats.get(key);
    const s = ART[key] || ART.chicago;
    const mat = this.windPatch(new THREE.MeshBasicMaterial({ color: new THREE.Color(s.outlineCol || '#1b2228'), side: THREE.BackSide, fog: true }));
    this.outlineMats.set(key, mat);
    return mat;
  }

  // Bake one soft shadow blob under each object of one tile. Cheap: only runs
  // when that tile or the style changes, never in the frame loop.
  stampPaperShadows(tile, tv) {
    const d = tv.shadeData;
    const per = N / WORLD;
    d.fill(0);
    const stamp = (wx, wz, r, strength) => {
      const cx = (wx + WORLD / 2) * per, cz = (wz + WORLD / 2) * per;
      const rad = Math.max(1, r * per);
      const j0 = Math.max(0, Math.floor(cx - rad)), j1 = Math.min(N - 1, Math.ceil(cx + rad));
      const i0 = Math.max(0, Math.floor(cz - rad)), i1 = Math.min(N - 1, Math.ceil(cz + rad));
      for (let iz = i0; iz <= i1; iz++) {
        for (let jx = j0; jx <= j1; jx++) {
          const q = Math.hypot(jx + 0.5 - cx, iz + 0.5 - cz) / rad;
          if (q >= 1) continue;
          const v = (1 - q) * (1 - q) * strength * 255;
          const k = iz * N + jx;
          if (v > d[k]) d[k] = v;
        }
      }
    };
    for (const it of tile.items) {
      const sc = it.scale || 1;
      if (it.kind === 'build') stamp(it.x + 1.5, it.z + 1.1, 4.6, 0.95);
      else if (it.kind === 'tree') stamp(it.x + 0.5, it.z + 0.38, 1.6 * sc, 0.9);
      else if (it.kind === 'bush') stamp(it.x + 0.3, it.z + 0.24, 1.0 * sc, 0.85);
      else if (it.kind === 'rock') stamp(it.x + 0.24, it.z + 0.2, 0.85 * sc, 0.8);
      else if (it.kind === 'lamp') stamp(it.x + 0.24, it.z + 0.2, 0.68, 0.75);
      else if (it.kind === 'bench') stamp(it.x + 0.24, it.z + 0.2, 0.95, 0.75);
      else if (it.kind === 'car') stamp(it.x + 0.2, it.z + 0.15, 1.45 * sc, 0.78);
      else if (it.kind === 'platform') stamp(it.x + 0.3, it.z + 0.3, 2.4 * sc, 0.7);
      else if (it.kind === 'track') stamp(it.x + 0.1, it.z + 0.1, 1.5 * sc, 0.4);
    }
    for (const [key] of tile.walls) {
      const [x, z] = tile.cellCenter(key % N, Math.floor(key / N));
      stamp(x, z, 0.55, 0.65);
    }
    tv.shadeTex.needsUpdate = true;
  }

  // Realistic: soft dark patches under every house edge and tree, baked once
  // per tile into the same small shade texture the paper look uses. No lights
  // and nothing extra in the frame loop.
  stampRealShadows(tile, tv) {
    const d = tv.shadeData;
    const per = N / WORLD;
    d.fill(0);
    const put = (k, v) => { const b = v * 255; if (b > d[k]) d[k] = Math.min(255, b); };
    const stampCircle = (wx, wz, rx, rz, strength) => {
      const cx = (wx + WORLD / 2) * per, cz = (wz + WORLD / 2) * per;
      const prx = Math.max(1.2, rx * per), prz = Math.max(1.2, rz * per);
      const j0 = Math.max(0, Math.floor(cx - prx)), j1 = Math.min(N - 1, Math.ceil(cx + prx));
      const i0 = Math.max(0, Math.floor(cz - prz)), i1 = Math.min(N - 1, Math.ceil(cz + prz));
      for (let iz = i0; iz <= i1; iz++) for (let jx = j0; jx <= j1; jx++) {
        const qx = (jx + 0.5 - cx) / prx, qz = (iz + 0.5 - cz) / prz;
        const q = Math.hypot(qx, qz);
        if (q >= 1) continue;
        put(iz * N + jx, (1 - q) * (1 - q) * strength);
      }
    };
    const stampRect = (wx, wz, hx, hz, rot, margin, strength) => {
      const c = Math.cos(rot || 0), s = Math.sin(rot || 0);
      const r = (Math.hypot(hx, hz) + margin) * per;
      const cx = (wx + WORLD / 2) * per, cz = (wz + WORLD / 2) * per;
      const j0 = Math.max(0, Math.floor(cx - r)), j1 = Math.min(N - 1, Math.ceil(cx + r));
      const i0 = Math.max(0, Math.floor(cz - r)), i1 = Math.min(N - 1, Math.ceil(cz + r));
      for (let iz = i0; iz <= i1; iz++) for (let jx = j0; jx <= j1; jx++) {
        const dx = (jx + 0.5) / per - WORLD / 2 - wx, dz = (iz + 0.5) / per - WORLD / 2 - wz;
        const lx = dx * c + dz * s, lz = -dx * s + dz * c;
        const ox = Math.max(Math.abs(lx) - hx, 0), oz = Math.max(Math.abs(lz) - hz, 0);
        const od = Math.hypot(ox, oz) / margin;
        if (od >= 1) continue;
        put(iz * N + jx, (1 - od) * (1 - od) * strength);
      }
    };
    for (const it of tile.items) {
      const sc = it.scale || 1;
      if (it.kind === 'build') {
        const era = eraOf(it);
        const sk = normalizeStyleKey(tile.itemStyleKey(it));
        const M = buildingSize(era, ART[sk] || this.style, it.floors || 1);
        stampRect(it.x, it.z + 0.15, M.w / 2 + 0.05, M.d / 2 + 0.22, it.rot || 0, 0.95, 0.92);
      } else if (it.kind === 'tree') {
        const form = it.form || 'pine';
        const sk = normalizeStyleKey(tile.itemStyleKey(it));
        const size = sk === 'realistic' ? realTreeSize(form, 1) : (TREE_SIZE[form] || TREE_SIZE.round);
        const r = size.w * (sk === 'realistic' ? 0.46 : 0.44) * sc + 0.12;
        stampCircle(it.x + 0.10, it.z + 0.08, r, r, 0.78);
      } else if (it.kind === 'bush') {
        stampCircle(it.x + 0.06, it.z + 0.05, 0.55 * sc + 0.08, 0.55 * sc + 0.08, 0.6);
      }
    }
    tv.shadeTex.needsUpdate = true;
  }

  // Neon: bake the painted light on the ground once per world. Lamp pools are
  // warm and round; each sign throws a long soft streak down the road in its own
  // colour. One texture fetch in the ground shader, nothing per frame.
  stampNeonGlow(tile, tv, styleKey) {
    const d = tv.glowData;
    const per = N / WORLD;
    d.fill(0);
    const add = (wx, wz, rx, rz, hex, strength) => {
      const c = hexToRgb01(hex);
      const cx = (wx + WORLD / 2) * per, cz = (wz + WORLD / 2) * per;
      const j0 = Math.max(0, Math.floor(cx - rx * per)), j1 = Math.min(N - 1, Math.ceil(cx + rx * per));
      const i0 = Math.max(0, Math.floor(cz - rz * per)), i1 = Math.min(N - 1, Math.ceil(cz + rz * per));
      for (let iz = i0; iz <= i1; iz++) {
        for (let jx = j0; jx <= j1; jx++) {
          const dx = (jx + 0.5 - cx) / (rx * per), dz = (iz + 0.5 - cz) / (rz * per);
          const q = dx * dx + dz * dz;
          if (q >= 1) continue;
          const f = (1 - q) * (1 - q) * strength;
          const k = (iz * N + jx) * 4;
          d[k] = Math.min(255, d[k] + c[0] * 255 * f);
          d[k + 1] = Math.min(255, d[k + 1] + c[1] * 255 * f);
          d[k + 2] = Math.min(255, d[k + 2] + c[2] * 255 * f);
          d[k + 3] = 255;
        }
      }
    };
    const signs = (ART[styleKey] || this.style).neonSigns || ['#ff3fa4', '#39e6ff', '#ffb43f'];
    for (const it of tile.items) {
      if (it.kind === 'lamp') add(it.x, it.z, 2.6, 2.6, '#ffc27a', 0.95);
      else if (it.kind === 'platform') add(it.x, it.z, 2.2, 2.8, '#ffc27a', 0.55);
      else if (it.kind === 'build') {
        const sc = signs[Math.abs(Math.floor(it.seed || 0)) % signs.length];
        add(it.x, it.z - 3.4, 1.2, 4.6, sc, 0.72);
      }
    }
    tv.glowTex.needsUpdate = true;
  }

  // Build the merged meshes of one tile: its objects and its walls. A normal
  // tile has one look, so it stays one mesh and one draw call. Only a tile that
  // holds pieces with different looks is split by look.
  buildTileSolids(tv, tile, bakedOverride) {
    const tileKey = tile.styleKey || this.styleKey;
    const groups = new Map();
    const group = (key) => {
      const k = normalizeStyleKey(key);
      let g = groups.get(k);
      if (!g) {
        const def = ART[k] || ART.chicago;
        g = new Mesh(def, k);
        // A Realistic tile with baked corner light skips the pass 3 painted
        // bands. Other styles never use baked corner light.
        g.baked = !!def.realistic && (bakedOverride !== undefined ? bakedOverride : !!tile.vlight);
        groups.set(k, g);
      }
      return g;
    };
    // trees close to the camera are real shapes; farther ones are flat strips
    const nearDist = this.nearTrees || Math.max(12, this.dist * 1.35);
    // Realistic trees are drawn as real geometry only near the camera; the
    // flat far cards take over sooner, so far trees stop costing crown work.
    const nearReal = this.nearTrees || Math.max(15, this.dist * 0.95);
    const cp = this.camera.position;
    if (!this.builtAtCam) this.builtAtCam = new THREE.Vector3().copy(cp);
    const far = [];
    const near = [];
    // a tree, bush or building takes the season of the patch it stands in, but
    // only where the patch is strong enough to read
    const seasonOf = (it) => {
      const [cx, cz] = tile.toCell(it.x, it.z);
      const v = tile.cell(cx, cz) === 0 ? 0 : tile.season[cz * N + cx] || 0;
      return (v >> 2) >= 16 ? (v & 3) : 0;
    };
    for (const it of tile.items) {
      const sk = normalizeStyleKey(tile.itemStyleKey(it));
      const style = ART[sk] || ART.chicago;
      const season = seasonOf(it);
      if (it.kind === 'build') {
        const sel = this.windowSel && this.windowSel.item === it ? this.windowSel.index : -1;
        addBuilding(group(sk), { ...it, eraDef: eraOf(it), season, _winSel: sel }, style);
      } else if (it.kind === 'tree') {
        if (sk === 'realistic') {
          // Realistic: keep every tree's vertex block (baked light and old
          // saves stay aligned) and its triangle list, then choose which
          // trees are real by swapping the tile index buffer. Switching is
          // cheap enough to run at the exact switch distance while walking.
          const m = group(sk);
          const d = Math.hypot(it.x - cp.x, it.z - cp.z);
          const inNear = d <= nearReal;
          let st = this.treeLod.get(it);
          if (!st) {
            st = { builtReal: inNear, mix: inNear ? 0 : 1, target: inNear ? 0 : 1 };
            this.treeLod.set(it, st);
          } else if (!st.builtReal && inNear) {
            st.builtReal = true; st.mix = 1; st.target = 0;
          } else if (st.builtReal) {
            if (inNear) st.target = 0;
            else { st.target = 1; if (st.mix >= 0.999) st.builtReal = false; }
          } else st.target = 1;
          const prevSkip = m.skipIdx, prevCap = m.captureIdx;
          m.skipIdx = true;
          m.captureIdx = [];
          addTree(m, { ...it, season }, style);
          if (season === 2) addSnow(m, it, style);
          const cap = new Uint32Array(m.captureIdx);
          m.captureIdx = prevCap;
          m.skipIdx = prevSkip;
          if (!m.treeCaps) m.treeCaps = [];
          m.treeCaps.push({ ref: it, state: st, idx: cap });
          far.push({ ...it, _style: sk, _ref: it, _state: st });
          if (st.builtReal) near.push({ ...it, _style: sk });
        } else {
          // Other looks: trees beyond the near distance use flat far cards.
          const isFar = Math.hypot(it.x - cp.x, it.z - cp.z) > nearDist;
          if (isFar) far.push({ ...it, _style: sk });
          else {
            const m = group(sk);
            addTree(m, { ...it, season }, style);
            if (season === 2) addSnow(m, it, style);
          }
        }
      } else if (it.kind === 'bush') addBush(group(sk), { ...it, season }, style);
      else if (it.kind === 'rock') addRock(group(sk), it, style);
      else if (it.kind === 'lamp') addLamp(group(sk), it, style);
      else if (it.kind === 'bench') addBench(group(sk), it, style);
      else if (it.kind === 'car') addCar(group(sk), it, style);
      else if (it.kind === 'platform') addPlatform(group(sk), it, style);
      else if (it.kind === 'track') addTrack(group(sk), it, style);
    }
    // Walls, bridges and fences take the tile's own look.
    const style = ART[tileKey] || ART.chicago;
    const m = group(tileKey);
    const W = tile.walls;
    const bridge = bridgeLayout(tile.world, tile);
    const isBridgeCell = (cx, cz) => bridge.cells.has((tile.tx * N + cx) + ',' + (tile.tz * N + cz));
    const sameWall = (cx, cz, w) => {
      if (cx < 0 || cz < 0 || cx >= N || cz >= N) return false;
      if (isBridgeCell(cx, cz)) return false;
      const o = W.get(cz * N + cx);
      return !!o && o.kind === w.kind && o.axis === w.axis;
    };
    const runOf = (cx, cz, w) => {
      let lo = 0, hi = 0;
      while (sameWall(w.axis === 0 ? cx : cx - lo - 1, w.axis === 0 ? cz - lo - 1 : cz, w)) lo++;
      while (sameWall(w.axis === 0 ? cx : cx + hi + 1, w.axis === 0 ? cz + hi + 1 : cz, w)) hi++;
      return [lo, hi];
    };
    for (const [key, w] of W) {
      if (w.kind === 'fence') continue;
      const cx = key % N, cz = Math.floor(key / N);
      if (isBridgeCell(cx, cz)) continue;
      const [x, z] = tile.cellCenter(cx, cz);
      const [lo, hi] = runOf(cx, cz, w);
      if (lo > 0) continue;
      const wc = hi + 1;
      addWallSegment(m, x - CELL / 2, z - CELL / 2, w.axis, w.kind, style, wc, false, false);
    }
    for (const b of bridge.bridges) {
      if (b.owner === tile.tx + ',' + tile.tz) addBridge(m, b.cells, style);
    }
    const world = tile.world;
    let fenceCells = null;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const nt = dx || dz ? world.tiles.get((tile.tx + dx) + ',' + (tile.tz + dz)) : tile;
      if (!nt || !nt.walls.size) continue;
      for (const [key, w] of nt.walls) {
        if (w.kind !== 'fence') continue;
        if (!fenceCells) fenceCells = [];
        fenceCells.push({ gx: nt.tx * N + (key % N), gz: nt.tz * N + Math.floor(key / N), axis: w.axis });
      }
    }
    if (fenceCells) {
      const wpos = (g) => (g + 0.5) * CELL - HALF;
      const { posts, panels } = fenceLayout(fenceCells);
      for (const p of posts) {
        if (Math.floor(p.gx / N) === tile.tx && Math.floor(p.gz / N) === tile.tz) {
          addFencePost(m, wpos(p.gx), wpos(p.gz), style);
        }
      }
      for (const [a, b] of panels) {
        if (Math.floor(a.gx / N) === tile.tx && Math.floor(a.gz / N) === tile.tz) {
          addFencePanel(m, wpos(a.gx), wpos(a.gz), wpos(b.gx), wpos(b.gz), style);
        }
      }
    }
    // Realistic main road: a low raised kerb strip along the straight segment
    // at the test view. The pale edge lines and stop line are drawn by the
    // ground shader from the lane mask, so they add no triangles.
    if (style.realistic) {
      const prev = m.realSurf;
      m.realSurf = 0;
      if (tile.tx === 1 && tile.tz === 1) {
        m.box(33.75, 0.03, 79.875, 0.10, 0.06, 7.75, '#8f918c');
      } else if (tile.tx === 0 && tile.tz === 1) {
        m.box(29.25, 0.03, 79.875, 0.10, 0.06, 7.75, '#8f918c');
      }
      m.realSurf = prev;
    }
    tv.far = far;
    tv.near = near;
    for (const mesh of tv.solids || []) { this.scene.remove(mesh); mesh.geometry.dispose(); }
    for (const mesh of tv.outlines || []) { this.scene.remove(mesh); mesh.geometry.dispose(); }
    tv.solids = [];
    tv.outlines = [];
    tv.realSolids = [];
    tv.lodMeshes = [];
    tv.meshPos = [];
    tv.meshIdx = [];
    const shadowOn = this.shadows && (this.styleKey === 'chicago' || this.styleKey === 'greywater' || this.styleKey === 'realistic');
    let paperShadows = false, neonGlow = false, realShadows = false;
    for (const [key, mesh] of groups) {
      if (!mesh.pos.length) continue;
      const s = ART[key] || ART.chicago;
      const lodCaps = mesh.treeCaps && mesh.treeCaps.length ? mesh.treeCaps : null;
      const baseIdx = lodCaps ? Uint32Array.from(mesh.idx) : null;
      if (lodCaps) {
        for (const c of lodCaps) {
          if (!c.state.builtReal) continue;
          for (let i = 0; i < c.idx.length; i++) mesh.idx.push(c.idx[i]);
        }
      }
      const offset = tv.meshPos.length / 3;
      for (let i = 0; i < mesh.pos.length; i++) tv.meshPos.push(mesh.pos[i]);
      for (let i = 0; i < mesh.idx.length; i++) tv.meshIdx.push(mesh.idx[i] + offset);
      const g = this.geometryFrom(mesh.pos, mesh.nor, mesh.col, mesh.idx, mesh.sway, mesh.paperUV, mesh.realMats, s.realistic ? mesh.light : null);
      const solid = new THREE.Mesh(g, this.solidMaterialFor(key));
      solid.castShadow = shadowOn;
      solid.receiveShadow = shadowOn;
      this.scene.add(solid);
      tv.solids.push(solid);
      if (baseIdx) tv.lodMeshes.push({ solid, baseIdx, caps: lodCaps });
      if (s.realistic) tv.realSolids.push(solid);
      if (s.outline && mesh.oPos.length) {
        const og = new THREE.BufferGeometry();
        og.setAttribute('position', new THREE.Float32BufferAttribute(mesh.oPos, 3));
        og.setAttribute('sway', new THREE.Float32BufferAttribute(mesh.oSway, 1));
        og.setIndex(new THREE.Uint32BufferAttribute(mesh.oIdx, 1));
        og.computeBoundingSphere();
        const outline = new THREE.Mesh(og, this.outlineMaterialFor(key));
        outline.renderOrder = -1;
        this.scene.add(outline);
        tv.outlines.push(outline);
      }
      if (s.paper || s.lowpoly || s.clay) paperShadows = true;
      if (s.neon) neonGlow = true;
      if (s.realistic) realShadows = true;
    }
    tv.winFrames = 0;
    for (const mesh of groups.values()) tv.winFrames += mesh.winFrames || 0;
    if (paperShadows) this.stampPaperShadows(tile, tv);
    if (neonGlow) this.stampNeonGlow(tile, tv, 'neon');
    if (realShadows) this.stampRealShadows(tile, tv);
    // Apply saved corner light. If the saved values do not match this
    // geometry (for example after a style change), rebuild once with the old
    // painted bands and neutral light.
    if (tile.vlight && bakedOverride === undefined) {
      if (!this.applySolidLight(tv, tile)) {
        this.buildTileSolids(tv, tile, false);
        return;
      }
    }
    tv.built = true;
    this.shadowDirty = true;
  }

  // Apply saved solid corner light to the Realistic meshes of one tile.
  applySolidLight(tv, tile) {
    const solids = tv.realSolids || [];
    let total = 0;
    for (const m of solids) total += m.geometry.attributes.position.count;
    if (!tile.vlight || !tile.vlightN || tile.vlightN !== total) return false;
    const q = decodeLightRLE(tile.vlight, total);
    if (!q) return false;
    let off = 0;
    for (const m of solids) {
      const g = m.geometry;
      const attr = g.attributes.aLight;
      const n = g.attributes.position.count;
      if (attr) {
        const arr = attr.array;
        for (let i = 0; i < n; i++) arr[i] = dequantizeLight(q[off + i]);
        attr.needsUpdate = true;
      }
      off += n;
    }
    return true;
  }

  // Apply saved ground corner light to one tile's ground mesh.
  applyGroundLight(tv, tile) {
    const attr = tv.ground.geometry.attributes.aLight;
    const n = attr.array.length;
    if (tile && tile.glight) {
      const q = decodeLightRLE(tile.glight, n);
      if (q) {
        const arr = attr.array;
        for (let i = 0; i < n; i++) arr[i] = dequantizeLight(q[i]);
        attr.needsUpdate = true;
        tv.mat.uniforms.uBakedOn.value = 1;
        this.shadowDirty = true;
        return true;
      }
    }
    attr.array.fill(0);
    attr.needsUpdate = true;
    tv.mat.uniforms.uBakedOn.value = 0;
    this.shadowDirty = true;
    return false;
  }

  syncTileLight(tv, tile) {
    const src = (tile && tile.glight) || null;
    if (tv.glightSrc === src) return;
    tv.glightSrc = src;
    this.applyGroundLight(tv, tile);
  }

  // True when every loaded Realistic tile has baked ground light. The old
  // real-time shadow catcher is then hidden so only the baked ground shadows
  // show, not two shadow systems at once.
  groundFullyBaked() {
    if (this.styleKey !== 'realistic') return false;
    let n = 0;
    for (const tv of this.tileViews.values()) {
      if (this.tileStyleKey(tv.tile) !== 'realistic') continue;
      if (!tv.tile || !tv.tile.glight) return false;
      n++;
    }
    return n > 0;
  }

  // Work out one light value per corner of the Realistic solids of one tile.
  // Three cheap things: face normal against the sun, height above ground, and
  // nearness to the ground or a corner/recess. Returns quantized levels 1..15.
  computeSolidLight(tv) {
    const solids = tv.realSolids || [];
    let total = 0;
    for (const m of solids) total += m.geometry.attributes.position.count;
    if (!total) return { q: new Uint8Array(0), verts: 0, hardMs: 0 };
    const t0 = performance.now();
    // Hard-edge corners: vertices at the same place with more than one face
    // direction are corners. A small spatial hash keeps this one pass.
    const edgeMap = new Map();
    const keyOf = (x, y, z) => {
      const ix = Math.round(x * 25) + 1024;
      const iy = Math.round(y * 25);
      const iz = Math.round(z * 25) + 1024;
      return ix | (iz << 11) | (iy << 22);
    };
    const codeOf = (nx, ny, nz) => {
      const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
      if (ax >= ay && ax >= az) return nx >= 0 ? 0 : 1;
      if (ay >= az) return ny >= 0 ? 2 : 3;
      return nz >= 0 ? 4 : 5;
    };
    for (const m of solids) {
      const pos = m.geometry.attributes.position.array;
      const nor = m.geometry.attributes.normal.array;
      for (let i = 0, n = pos.length / 3; i < n; i++) {
        const k = keyOf(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
        const code = codeOf(nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]);
        edgeMap.set(k, (edgeMap.get(k) || 0) | (1 << code));
      }
    }
    const pop = new Uint8Array(64);
    for (let i = 1; i < 64; i++) pop[i] = pop[i >> 1] + (i & 1);
    const hardMs = performance.now() - t0;
    const q = new Uint8Array(total);
    const smooth = (a, b, x) => {
      const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    const sx = SUN_DIR.x, sy = SUN_DIR.y, sz = SUN_DIR.z;
    let off = 0;
    for (const m of solids) {
      const g = m.geometry;
      const pos = g.attributes.position.array;
      const nor = g.attributes.normal.array;
      const real = g.attributes.aReal ? g.attributes.aReal.array : null;
      const lightAttr = g.attributes.aLight;
      const lightArr = lightAttr ? lightAttr.array : null;
      const n = pos.length / 3;
      for (let i = 0; i < n; i++) {
        const px = pos[i * 3], py = pos[i * 3 + 1], pz = pos[i * 3 + 2];
        const nx = nor[i * 3], ny = nor[i * 3 + 1], nz = nor[i * 3 + 2];
        const ndl = nx * sx + ny * sy + nz * sz;
        const surf = real ? Math.floor(real[i] + 0.05) : 0;
        // leaf crowns get a stronger sun/underside split than walls, so the
        // same baked corner light reads clearly on the rounded lumps
        const sunF = surf === 9
          ? 0.64 + 0.36 * Math.max(0, Math.min(1, ndl)) + 0.04 * Math.max(0, ny)
          : 0.78 + 0.22 * Math.max(0, Math.min(1, ndl)) + 0.05 * Math.max(0, ny);
        const heightF = 0.90 + 0.10 * smooth(0, 2.5, py);
        const groundF = 0.86 + 0.14 * smooth(0, 0.45, py);
        const detailF = (surf === 0 || surf === 10) ? 0.92 : 1.0;
        const mask = edgeMap.get(keyOf(px, py, pz)) || 0;
        const cornerF = 1 - 0.06 * (pop[mask] > 1 ? 1 : 0);
        let light = sunF * heightF * groundF * detailF * cornerF;
        light = Math.max(0.35, Math.min(1.0, light));
        const qv = quantizeLight(light);
        q[off + i] = qv;
        if (lightArr) lightArr[i] = dequantizeLight(qv);
      }
      if (lightAttr) lightAttr.needsUpdate = true;
      off += n;
    }
    return { q, verts: total, hardMs };
  }

  // Bake one tile: solid corner light and ground corner light, in one pass.
  bakeTileLight(tile, tv, all) {
    const t0 = performance.now();
    // Build the Realistic solids without the pass 3 painted bands, so the
    // baked corner light is the only shading system.
    this.buildTileSolids(tv, tile, true);
    const solid = this.computeSolidLight(tv);
    if (solid.verts) {
      tile.vlight = encodeLightRLE(solid.q);
      tile.vlightN = solid.verts;
    } else {
      delete tile.vlight;
      tile.vlightN = 0;
    }
    // One shadow picture for this tile, from houses, trees and fences. It is
    // not saved as a PNG for Realistic; only the ground corner values are.
    const src = bakeSources(tile.world, tile, all, true);
    const px = bakeTilePixels(tile, src, { warm: false });
    const gAttr = tv.ground.geometry.attributes.aLight;
    const gn = gAttr.array.length;
    const gq = new Uint8Array(gn);
    const gpos = tv.ground.geometry.attributes.position.array;
    for (let i = 0; i < gn; i++) {
      const wx = tile.ox + gpos[i * 3];
      const wz = tile.oz + gpos[i * 3 + 2];
      const sh = shadowAt(px, tile, wx, wz);
      const gl = 1 - sh * 0.58;
      const qv = quantizeLight(gl);
      gq[i] = qv;
      gAttr.array[i] = dequantizeLight(qv);
    }
    gAttr.needsUpdate = true;
    tile.glight = encodeLightRLE(gq);
    tv.glightSrc = tile.glight;
    tv.mat.uniforms.uBakedOn.value = 1;
    // Realistic uses the baked ground corners, not the old PNG ground bake.
    delete tile.bake;
    delete tile.bakeDecoded;
    this.syncTileBake(tv, tile);
    return {
      ms: performance.now() - t0,
      verts: solid.verts,
      groundVerts: gn,
      solidBytes: tile.vlight ? tile.vlight.length : 0,
      groundBytes: tile.glight.length,
      hardMs: solid.hardMs,
    };
  }

  // ---- tile views --------------------------------------------------------
  tileStyleKey(tile) {
    return normalizeStyleKey(tile && tile.styleKey ? tile.styleKey : this.styleKey);
  }

  applyTileStyle(tv, tile) {
    const key = this.tileStyleKey(tile);
    if (tv.tileStyle === key && tv.styleDefault === this.styleKey) return;
    this.applyStyleUniformValues(tv.mat.uniforms, key);
    tv.tileStyle = key;
    tv.styleDefault = this.styleKey;
    // Only Realistic needs the 48 x 48 ground grid for corner light. Other
    // looks keep the cheap 1 x 1 ground plane they always had.
    const wantSeg = key === 'realistic' ? GROUND_SEG : 1;
    if (tv.groundSeg !== wantSeg) {
      const old = tv.ground.geometry;
      tv.ground.geometry = groundGeometry(wantSeg);
      old.dispose();
      tv.groundSeg = wantSeg;
      this.applyGroundLight(tv, tv.tile);
      tv.glightSrc = (tv.tile && tv.tile.glight) || null;
    }
  }

  makeTileMaterial(tv) {
    const u = this.makeStyleUniformValues(this.tileStyleKey(tv.tile));
    u.uIds = { value: tv.idTex };
    u.uSeasonId = { value: tv.seasonIdTex };
    u.uSeasonAmt = { value: tv.seasonAmtTex };
    u.uShade = { value: tv.shadeTex };
    u.uGlow = { value: tv.glowTex };
    u.uBake = { value: tv.bakeTex };
    u.uBakeOn = { value: 0 };
    u.uBakedOn = { value: 0 };
    u.uSeasonOn = { value: 0 };
    return new THREE.ShaderMaterial({ uniforms: u, vertexShader: GROUND_VERT, fragmentShader: GROUND_FRAG });
  }

  makeTileView(tile) {
    const tv = { key: tile.key, tile };
    const tex = (data, filter, fmt) => {
      const t = new THREE.DataTexture(data, N, N, fmt || THREE.RedFormat);
      t.magFilter = filter;
      t.minFilter = filter;
      t.generateMipmaps = false;
      t.unpackAlignment = 1;
      t.needsUpdate = true;
      return t;
    };
    // id in red, lane-line mask in green: one texture read in the ground shader
    tv.idData = new Uint8Array(N * N * 2);
    tv.idTex = tex(tv.idData, THREE.NearestFilter, THREE.RGFormat);
    tv.seasonIdData = new Uint8Array(N * N);
    tv.seasonIdTex = tex(tv.seasonIdData, THREE.NearestFilter);
    tv.seasonAmtData = new Uint8Array(N * N);
    tv.seasonAmtTex = tex(tv.seasonAmtData, THREE.LinearFilter);
    tv.shadeData = new Uint8Array(N * N);
    tv.shadeTex = tex(tv.shadeData, THREE.LinearFilter);
    tv.glowData = new Uint8Array(N * N * 4);
    tv.glowTex = tex(tv.glowData, THREE.LinearFilter, THREE.RGBAFormat);
    // baked light starts as a 1 x 1 black stand-in until a bake is loaded
    tv.bakeTex = this.blankBakeTex();
    tv.bakeRef = null;
    tv.bakeSrc = null;
    tv.mat = this.makeTileMaterial(tv);
    tv.groundSeg = this.tileStyleKey(tile) === 'realistic' ? GROUND_SEG : 1;
    tv.ground = new THREE.Mesh(groundGeometry(tv.groundSeg), tv.mat);
    tv.ground.position.set(tile.ox, 0, tile.oz);
    this.scene.add(tv.ground);
    tv.solids = [];
    tv.outlines = [];
    tv.realSolids = [];
    tv.lodMeshes = [];
    tv.tileStyle = '';
    tv.styleDefault = '';
    tv.far = [];
    tv.near = [];
    tv.meshPos = null;
    tv.meshIdx = null;
    tv.built = false;
    tv.glightSrc = null;
    this.syncTileLight(tv, tile);
    this.tileViews.set(tile.key, tv);
    return tv;
  }

  disposeTileView(tv) {
    this.scene.remove(tv.ground);
    tv.ground.geometry.dispose();
    tv.mat.dispose();
    for (const t of [tv.idTex, tv.seasonIdTex, tv.seasonAmtTex, tv.shadeTex, tv.glowTex, tv.bakeTex]) t.dispose();
    // the compressed bake stays on the tile; its 256 x 256 pixels are made
    // again from it when the tile scrolls back into view, so memory is freed
    if (tv.tile && tv.tile.bake) tv.tile.bakeDecoded = undefined;
    for (const mesh of tv.solids || []) { this.scene.remove(mesh); mesh.geometry.dispose(); }
    for (const mesh of tv.outlines || []) { this.scene.remove(mesh); mesh.geometry.dispose(); }
    tv.solids = [];
    tv.outlines = [];
    tv.realSolids = [];
    tv.lodMeshes = [];
  }

  blankBakeTex() {
    const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat);
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    return t;
  }

  // Baked light for one tile view. tile.bake holds the small compressed image
  // saved with the map; tile.bakeDecoded holds its 256 x 256 pixels while the
  // tile is on screen. The pixels go into one data texture read by the ground
  // shader. No bake: a 1 x 1 stand-in and uBakeOn = 0, so the shader skips it.
  syncTileBake(tv, tile) {
    if (!tile) {
      if (tv.bakeRef !== null) this.setTileBake(tv, null);
      tv.bakeSrc = null;
      return;
    }
    if (tile.bake && !tile.bakeDecoded && tv.bakeSrc !== tile.bake) {
      const src = tile.bake;
      tv.bakeSrc = src;
      decodeBake(src).then((px) => {
        if (tile.bake !== src) return;          // cleared or replaced while reading
        tile.bakeDecoded = px;
        const cur = this.tileViews.get(tile.key);
        if (cur && cur.tile === tile) this.setTileBake(cur, px);
      }).catch(() => { /* a bad image just stays unbaked */ });
    }
    if (!tile.bake) tv.bakeSrc = null;
    const px = (tile.bake && tile.bakeDecoded) || null;
    if (tv.bakeRef !== px) this.setTileBake(tv, px);
  }

  setTileBake(tv, px) {
    const old = tv.bakeTex;
    let t;
    if (px && px.length === BAKE_SIZE * BAKE_SIZE * 4) {
      t = new THREE.DataTexture(px, BAKE_SIZE, BAKE_SIZE, THREE.RGBAFormat);
      t.magFilter = THREE.LinearFilter;
      t.minFilter = THREE.LinearFilter;
      t.generateMipmaps = false;
      t.needsUpdate = true;
      tv.mat.uniforms.uBakeOn.value = 1;
    } else {
      t = this.blankBakeTex();
      tv.mat.uniforms.uBakeOn.value = 0;
    }
    tv.bakeTex = t;
    tv.mat.uniforms.uBake.value = t;
    tv.bakeRef = px || null;
    if (old) old.dispose();
  }

  // Every tile on screen takes its current bake, or drops it. Called after a
  // bake, a clear, a load or a world change.
  refreshBakes(world) {
    for (const [key, tv] of this.tileViews) {
      const tile = world.tiles.get(key) || null;
      tv.tile = tile;
      this.syncTileBake(tv, tile);
      this.syncTileLight(tv, tile);
    }
    this.shadowDirty = true;
  }

  updateTileTextures(tv, tile) {
    const cells = tile.cells;
    for (let i = 0; i < N * N; i++) tv.idData[i * 2] = cells[i];
    tv.idTex.needsUpdate = true;
    const s = tile.season;
    let any = 0;
    for (let i = 0; i < s.length; i++) {
      tv.seasonIdData[i] = s[i] & 3;
      tv.seasonAmtData[i] = (s[i] >> 2) * 4;
      if (s[i]) any = 1;
    }
    tv.seasonIdTex.needsUpdate = true;
    tv.seasonAmtTex.needsUpdate = true;
    tv.mat.uniforms.uSeasonOn.value = any;
    this.updateRoadLines(tv, tile);
  }

  // Realistic lane lines: mark the centreline cells of roads at least 12 cells
  // (3 units) wide. The shader uses this small mask to draw a dashed pale line
  // on wide roads only; narrow roads and paths get none.
  updateRoadLines(tv, tile) {
    const d = tv.idData;
    if (!d) return;
    for (let i = 0; i < N * N; i++) d[i * 2 + 1] = 0;
    const world = tile.world;
    const get = (gx, gz) => {
      const tx = Math.floor(gx / N), tz = Math.floor(gz / N);
      const t = world && world.tiles.get(tx + ',' + tz);
      if (!t) return 0;
      const lx = gx - tx * N, lz = gz - tz * N;
      return t.cells[lz * N + lx];
    };
    const road = (v) => v === SURF.CEMENT;
    const baseX = tile.tx * N, baseZ = tile.tz * N;
    const cells = tile.cells;
    for (let cz = 0; cz < N; cz++) {
      for (let cx = 0; cx < N; cx++) {
        if (cells[cz * N + cx] !== SURF.CEMENT) continue;
        const gx = baseX + cx, gz = baseZ + cz;
        let xl = 0, xr = 0, zl = 0, zr = 0;
        while (xl < 16 && road(get(gx - xl - 1, gz))) xl++;
        while (xr < 16 && road(get(gx + xr + 1, gz))) xr++;
        while (zl < 16 && road(get(gx, gz - zl - 1))) zl++;
        while (zr < 16 && road(get(gx, gz + zr + 1))) zr++;
        const wx = xl + xr + 1, wz = zl + zr + 1;
        // The shorter extent is the road width; the longer one is its length.
        // A road longer in z is north-south, so its centre line runs along z.
        const o = (cz * N + cx) * 2 + 1;
        if (wx >= 12 && wx < wz) {
          const c = cx + (xr - xl + 1) / 2;
          if (Math.abs(cx + 0.5 - c) < 0.25) d[o] = 1;
          else if (Math.abs(cx - c) < 0.25) d[o] = 2;
          else if (Math.abs(cx + 1 - c) < 0.25) d[o] = 3;
        } else if (wz >= 12 && wz < wx) {
          const c = cz + (zr - zl + 1) / 2;
          if (Math.abs(cz + 0.5 - c) < 0.25) d[o] = 4;
          else if (Math.abs(cz - c) < 0.25) d[o] = 5;
          else if (Math.abs(cz + 1 - c) < 0.25) d[o] = 6;
        }
      }
    }
    // Main road at x ~ 32: pale edge lines along the straight kerb segment and
    // one stop line at the south-east corner of the intersection.
    if (tile.tx === 1 && tile.tz === 1) {
      for (let cz = 157; cz <= 206; cz++) d[(cz * N + 6) * 2 + 1] = 7;
      for (let cx = 0; cx <= 6; cx++) d[(128 * N + cx) * 2 + 1] = 9;
    } else if (tile.tx === 0 && tile.tz === 1) {
      for (let cz = 175; cz <= 220; cz++) d[(cz * N + 245) * 2 + 1] = 8;
    }
    // Sidewalk wetness: pack the nearest road direction (0 left, 1 right,
    // 2 down, 3 up) and distance in cells (1..3) into the unused green byte of
    // sidewalk cells, so the shader needs no extra texture reads for damp edges.
    for (let cz = 0; cz < N; cz++) {
      for (let cx = 0; cx < N; cx++) {
        const idx = cz * N + cx;
        if (cells[idx] !== SURF.SIDEWALK) continue;
        const gx = baseX + cx, gz = baseZ + cz;
        let best = 9, bdir = 0;
        for (let s = 1; s <= 3; s++) {
          if (s < best && get(gx - s, gz) === SURF.CEMENT) { best = s; bdir = 0; }
          if (s < best && get(gx + s, gz) === SURF.CEMENT) { best = s; bdir = 1; }
          if (s < best && get(gx, gz - s) === SURF.CEMENT) { best = s; bdir = 2; }
          if (s < best && get(gx, gz + s) === SURF.CEMENT) { best = s; bdir = 3; }
        }
        if (best <= 3) d[idx * 2 + 1] = 1 + bdir * 4 + (best - 1);
      }
    }
    tv.idTex.needsUpdate = true;
  }

  // Load the tiles around the camera and drop the ones that scrolled away. A
  // tile is drawn before the camera can see it: the block is 3 by 3 tiles, and
  // the camera sees about a quarter of one tile.
  // True when a tile has a fence cell close to the edge that faces (dx, dz).
  // A fence that crosses a tile edge is drawn by one tile from cells of both,
  // so those tiles depend on each other.
  fenceNearEdge(tile, dx, dz) {
    if (!tile || !tile.walls.size) return false;
    for (const [key, w] of tile.walls) {
      if (w.kind !== 'fence') continue;
      const cx = key % N, cz = Math.floor(key / N);
      const nearX = dx > 0 ? cx >= N - 2 : dx < 0 ? cx <= 1 : true;
      const nearZ = dz > 0 ? cz >= N - 2 : dz < 0 ? cz <= 1 : true;
      if (nearX && nearZ) return true;
    }
    return false;
  }

  syncWorld(world) {
    const keep = world.loadedKeys(this.target.x, this.target.z, this.loadRadius);
    const keepSet = new Set(keep);
    let changed = false;
    const rebuilt = new Set();
    for (const key of keep) {
      const [tx, tz] = key.split(',').map(Number);
      const tile = world.tile(tx, tz);
      let tv = this.tileViews.get(key);
      if (!tv) { tv = this.makeTileView(tile); changed = true; }
      tv.tile = tile;
      this.applyTileStyle(tv, tile);
      if (tile.dirty || this.dirty) {
        if (tile.dirty) this.updateTileTextures(tv, tile);
        this.buildTileSolids(tv, tile);
        tile.dirty = false;
        changed = true;
        rebuilt.add(key);
      }
      this.syncTileBake(tv, tile);
      this.syncTileLight(tv, tile);
    }
    // Road centre lines cross tile edges, so refresh them after every kept
    // tile has its cells, including newly loaded neighbours.
    if (changed) {
      for (const key of keep) {
        const t = world.tiles.get(key), tv = this.tileViews.get(key);
        if (t && tv) this.updateRoadLines(tv, t);
      }
    }
    // A fence that crosses a tile edge reads the cells of the next tile, so
    // when one tile is rebuilt its neighbour on that edge is rebuilt too.
    if (!this.dirty && rebuilt.size) {
      const extra = new Set();
      for (const key of rebuilt) {
        const [tx, tz] = key.split(',').map(Number);
        const tile = world.tiles.get(key);
        if (!tile) continue;
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dz) continue;
          const nk = (tx + dx) + ',' + (tz + dz);
          if (!keepSet.has(nk) || rebuilt.has(nk) || extra.has(nk)) continue;
          const nt = world.tiles.get(nk);
          if (!nt) continue;
          if (this.fenceNearEdge(tile, dx, dz) || this.fenceNearEdge(nt, -dx, -dz)) extra.add(nk);
        }
      }
      for (const nk of extra) {
        const nt = world.tiles.get(nk), tv = this.tileViews.get(nk);
        if (!nt || !tv) continue;
        this.buildTileSolids(tv, nt);
        changed = true;
      }
    }
    for (const [key, tv] of [...this.tileViews]) {
      if (!keepSet.has(key)) { this.disposeTileView(tv); this.tileViews.delete(key); changed = true; this.shadowDirty = true; }
    }
    this.dirty = false;
    this.realLodDirty = false;
    if (changed) { this.grassDirty = true; this.farDirty = true; }
  }

  // ---- far trees: flat strips with four pictures of the same tree --------
  treeAtlas() {
    if (this.atlas && this.atlasStyle === this.styleKey) return this.atlas;
    const key = this.styleKey;
    const CW = 64, CH = 192, COLS = TREE_FORMS.length * 4;
    const cv = document.createElement('canvas');
    cv.width = CW * COLS;
    cv.height = CH;
    const ctx = cv.getContext('2d');
    const trunk = styleColour(this.style.trunk, key);
    const treeCol = (h) => {
      const c = styleColour(h, key);
      if (key !== 'realistic') return c;
      // match the deeper green of the real Realistic crowns
      const r = parseInt(c.slice(1, 3), 16), g = parseInt(c.slice(3, 5), 16), b = parseInt(c.slice(5, 7), 16);
      const f = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
      return '#' + f(r * 0.66) + f(g * 0.96) + f(b * 0.50);
    };
    const leaves = this.style.leaf.map(treeCol);
    const rnd = (i) => { const v = Math.sin(i * 127.1) * 43758.5453; return v - Math.floor(v); };
    for (let f = 0; f < TREE_FORMS.length; f++) {
      const form = TREE_FORMS[f];
      for (let a = 0; a < 4; a++) {
        const x0 = (f * 4 + a) * CW;
        ctx.save();
        ctx.translate(x0, 0);
        if (this.style.paper) {
          // paper: flat cut cards with a light cut edge, one card per layer
          const ec = this.style.paperEdge;
          const stroke = (p, fill) => {
            ctx.beginPath();
            ctx.moveTo(p[0][0], p[0][1]);
            for (let i = 1; i < p.length; i++) ctx.lineTo(p[i][0], p[i][1]);
            ctx.closePath();
            ctx.fillStyle = fill;
            ctx.fill();
            ctx.lineWidth = 4;
            ctx.strokeStyle = ec;
            ctx.stroke();
          };
          const tw = form === 'shrub' ? 4 : 6;
          ctx.fillStyle = trunk;
          ctx.fillRect(CW / 2 - tw / 2 + (a - 1.5) * 1.0, CH * (form === 'wide' ? 0.62 : 0.55), tw, CH);
          const cx = CW / 2 + (a - 1.5) * 2.2;
          const card = (y, rx, ry, col) => {
            const p = [];
            for (let i = 0; i < 8; i++) {
              const ang = (i / 8) * Math.PI * 2;
              p.push([cx + Math.cos(ang) * rx, y + Math.sin(ang) * ry]);
            }
            stroke(p, col);
          };
          if (form === 'pine') {
            card(CH * 0.44, CW * 0.42, CH * 0.1, leaves[0]);
            card(CH * 0.32, CW * 0.33, CH * 0.09, leaves[1]);
            card(CH * 0.22, CW * 0.23, CH * 0.07, leaves[2]);
          } else if (form === 'wide') {
            card(CH * 0.64, CW * 0.46, CH * 0.09, leaves[1]);
            card(CH * 0.54, CW * 0.38, CH * 0.08, leaves[0]);
            card(CH * 0.46, CW * 0.28, CH * 0.07, leaves[2]);
          } else if (form === 'shrub') {
            card(CH * 0.8, CW * 0.3, CH * 0.06, leaves[0]);
            card(CH * 0.72, CW * 0.22, CH * 0.05, leaves[1]);
          } else {
            card(CH * 0.46, CW * 0.36, CH * 0.12, leaves[0]);
            card(CH * 0.36, CW * 0.29, CH * 0.1, leaves[2]);
            card(CH * 0.28, CW * 0.21, CH * 0.08, leaves[1]);
          }
          ctx.restore();
          continue;
        }
        if (this.style.lowpoly) {
          // low-poly: big flat triangles, one tone per plane
          const tri = (p, fill) => {
            ctx.beginPath();
            ctx.moveTo(p[0][0], p[0][1]);
            for (let i = 1; i < p.length; i++) ctx.lineTo(p[i][0], p[i][1]);
            ctx.closePath();
            ctx.fillStyle = fill;
            ctx.fill();
          };
          const tw = form === 'shrub' ? 5 : 7;
          ctx.fillStyle = trunk;
          ctx.fillRect(CW / 2 - tw / 2 + (a - 1.5) * 1.2, CH * (form === 'wide' ? 0.6 : form === 'shrub' ? 0.72 : 0.5), tw, CH);
          const cx = CW / 2 + (a - 1.5) * 2.4;
          const crown = (y, rx, ry, colA, colB) => {
            const n = 5;
            const ring = [];
            for (let i = 0; i < n; i++) {
              const ang = (i / n) * Math.PI * 2;
              ring.push([cx + Math.cos(ang) * rx, y + Math.sin(ang) * ry]);
            }
            const top = [cx, y - ry * 1.5], bot = [cx, y + ry * 0.9];
            for (let i = 0; i < n; i++) {
              const p = ring[i], q = ring[(i + 1) % n];
              tri([top, p, q], i % 2 ? colA : colB);
              tri([bot, q, p], i % 2 ? colB : colA);
            }
          };
          if (form === 'pine') {
            crown(CH * 0.46, CW * 0.4, CH * 0.09, leaves[0], leaves[1]);
            crown(CH * 0.32, CW * 0.3, CH * 0.08, leaves[1], leaves[2]);
            crown(CH * 0.21, CW * 0.2, CH * 0.06, leaves[2], leaves[0]);
          } else if (form === 'wide') {
            crown(CH * 0.62, CW * 0.44, CH * 0.08, leaves[1], leaves[0]);
            crown(CH * 0.5, CW * 0.3, CH * 0.07, leaves[0], leaves[2]);
          } else if (form === 'shrub') {
            crown(CH * 0.78, CW * 0.28, CH * 0.06, leaves[0], leaves[1]);
          } else {
            crown(CH * 0.44, CW * 0.36, CH * 0.1, leaves[0], leaves[2]);
            crown(CH * 0.3, CW * 0.24, CH * 0.08, leaves[1], leaves[0]);
          }
          ctx.restore();
          continue;
        }
        if (this.style.realistic) {
          // realistic: leaf-tile crown with a ragged cut-out outline so far
          // cards match the real crowns between 16 and 30 m
          const tw = form === 'pine' ? 5 : 9;
          const topY = form === 'wide' ? 0.68 : form === 'pine' ? 0.58 : 0.62;
          const cx = CW / 2 + (a - 1.5) * 1.8;
          ctx.fillStyle = trunk;
          ctx.beginPath();
          ctx.moveTo(CW / 2 - tw / 2 + (a - 1.5), CH);
          ctx.lineTo(CW / 2 - tw * 0.3 + (a - 1.5), CH * topY);
          ctx.lineTo(CW / 2 + tw * 0.3 + (a - 1.5), CH * topY);
          ctx.lineTo(CW / 2 + tw / 2 + (a - 1.5), CH);
          ctx.closePath(); ctx.fill();
          ctx.save();
          ctx.beginPath(); ctx.rect(0, 0, CW, CH); ctx.clip();
          const leafImg = this.realTexU && this.realTexU.uTexLeaf && this.realTexU.uTexLeaf.value && this.realTexU.uTexLeaf.value.image;
          let pat = null;
          if (leafImg && leafImg.width > 32) {
            const tc = document.createElement('canvas'); tc.width = tc.height = 64;
            const tctx = tc.getContext('2d');
            tctx.drawImage(leafImg, 0, 0, 64, 64);
            const id = tctx.getImageData(0, 0, 64, 64);
            const dd = id.data;
            for (let i = 0; i < 64 * 64; i++) {
              const f = Math.min(1.16, 0.52 + (dd[i * 4 + 1] / 255) * 1.20) / 1.16;
              const v = Math.max(0, Math.min(255, Math.round(f * 255)));
              dd[i * 4] = v; dd[i * 4 + 1] = v; dd[i * 4 + 2] = v; dd[i * 4 + 3] = 255;
            }
            tctx.putImageData(id, 0, 0);
            pat = ctx.createPattern(tc, 'repeat');
          }
          // sage daylight tint that matches the lit Realistic crowns
          const tints = (this.style.leaf || ['#64855b', '#769668', '#55754e']).map((h) => {
            const c = styleColour(h, 'realistic');
            const r = parseInt(c.slice(1, 3), 16), g = parseInt(c.slice(3, 5), 16), b = parseInt(c.slice(5, 7), 16);
            return `rgb(${Math.min(255, Math.round(r * 0.86))},${Math.min(255, Math.round(g * 0.88))},${Math.min(255, Math.round(b * 0.86))})`;
          });
          const blob = (bx, by, rx, ry, colour) => {
            ctx.save();
            ctx.beginPath(); ctx.ellipse(cx + bx, CH * by, rx, ry, 0, 0, Math.PI * 2); ctx.clip();
            if (pat) {
              ctx.fillStyle = pat; ctx.fillRect(cx + bx - rx, CH * by - ry, rx * 2, ry * 2);
              ctx.globalCompositeOperation = 'multiply';
              ctx.fillStyle = colour; ctx.fillRect(cx + bx - rx, CH * by - ry, rx * 2, ry * 2);
            } else { ctx.fillStyle = colour; ctx.fillRect(cx + bx - rx, CH * by - ry, rx * 2, ry * 2); }
            ctx.restore();
          };
          if (form === 'pine') {
            blob(0, 0.31, CW * 0.25, CH * 0.10, tints[2]);
            blob(0, 0.42, CW * 0.31, CH * 0.11, tints[0]);
            blob(0, 0.53, CW * 0.23, CH * 0.09, tints[1]);
          } else if (form === 'wide') {
            blob(-CW * 0.22, 0.48, CW * 0.25, CH * 0.10, tints[2]);
            blob(CW * 0.22, 0.50, CW * 0.25, CH * 0.10, tints[1]);
            blob(0, 0.40, CW * 0.29, CH * 0.11, tints[0]);
            blob(-CW * 0.11, 0.57, CW * 0.24, CH * 0.09, tints[1]);
            blob(CW * 0.13, 0.58, CW * 0.23, CH * 0.09, tints[2]);
          } else {
            blob(0, 0.43, CW * 0.29, CH * 0.11, tints[0]);
            blob(-CW * 0.19, 0.51, CW * 0.23, CH * 0.09, tints[2]);
            blob(CW * 0.19, 0.52, CW * 0.22, CH * 0.09, tints[1]);
            blob(0, 0.59, CW * 0.21, CH * 0.08, tints[2]);
          }
          const fringe = (bx, by, rx, ry, cnt) => {
            for (let k = 0; k < cnt; k++) {
              const ang = (k / cnt) * Math.PI * 2 + (a + f) * 0.7;
              const px = cx + bx + Math.cos(ang) * rx * 0.92;
              const py = CH * by + Math.sin(ang) * ry * 1.05;
              ctx.save(); ctx.translate(px, py); ctx.rotate(ang + (k % 2 ? 0.5 : -0.3));
              ctx.fillStyle = k % 3 === 0 ? tints[2] : k % 3 === 1 ? tints[0] : tints[1];
              ctx.beginPath(); ctx.ellipse(0, 0, 4.0, 1.9, 0, 0, Math.PI * 2); ctx.fill();
              ctx.restore();
            }
          };
          if (form === 'pine') fringe(0, 0.42, CW * 0.30, CH * 0.11, 13);
          else if (form === 'wide') fringe(0, 0.48, CW * 0.37, CH * 0.13, 22);
          else fringe(0, 0.49, CW * 0.31, CH * 0.14, 18);
          ctx.globalCompositeOperation = 'source-atop';
          const grad = ctx.createLinearGradient(0, CH * 0.26, 0, CH * 0.74);
          grad.addColorStop(0, 'rgba(255,255,230,0.10)');
          grad.addColorStop(1, 'rgba(10,25,12,0.20)');
          ctx.fillStyle = grad; ctx.fillRect(0, 0, CW, CH);
          ctx.restore();
          ctx.restore();
          continue;
        }
        // trunk
        ctx.fillStyle = trunk;
        const tw = form === 'shrub' ? 5 : 7;
        ctx.fillRect(CW / 2 - tw / 2 + (a - 1.5) * 1.2, CH * (form === 'wide' ? 0.6 : form === 'shrub' ? 0.72 : 0.5), tw, CH);
        // crown: a few blobs, moved a little for each viewing angle
        const blob = (bx, by, br, colour) => {
          ctx.fillStyle = colour;
          ctx.beginPath();
          ctx.ellipse(CW / 2 + bx, CH * by, br, br * (form === 'wide' ? 0.62 : form === 'pine' ? 1.1 : 0.95), 0, 0, Math.PI * 2);
          ctx.fill();
        };
        const jitter = (a - 1.5) * 2.4;
        if (form === 'pine') {
          for (let i = 0; i < 3; i++) {
            const w = CW * (0.42 - i * 0.1), y = CH * (0.52 - i * 0.14);
            ctx.fillStyle = leaves[i % leaves.length];
            ctx.beginPath();
            ctx.moveTo(CW / 2 + jitter * (i + 1) * 0.4, y - CH * 0.2);
            ctx.lineTo(CW / 2 - w + jitter, y + CH * 0.08);
            ctx.lineTo(CW / 2 + w + jitter, y + CH * 0.08);
            ctx.closePath();
            ctx.fill();
          }
        } else if (form === 'wide') {
          blob(-CW * 0.24 + jitter, 0.62, CW * 0.3, leaves[1]);
          blob(CW * 0.24 + jitter, 0.64, CW * 0.32, leaves[0]);
          blob(jitter, 0.5, CW * 0.34, leaves[2]);
        } else if (form === 'shrub') {
          blob(-CW * 0.1 + jitter, 0.78, CW * 0.26, leaves[0]);
          blob(CW * 0.12 + jitter, 0.8, CW * 0.22, leaves[1]);
        } else {
          blob(jitter, 0.42, CW * 0.3, leaves[0]);
          blob(-CW * 0.14 + jitter, 0.55, CW * 0.24, leaves[2]);
          blob(CW * 0.14 + jitter, 0.56, CW * 0.22, leaves[1]);
          blob(jitter * 1.4, 0.68, CW * 0.18, leaves[0]);
        }
        ctx.restore();
      }
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    this.atlas = tex;
    this.atlasStyle = key;
    return tex;
  }

  farTreeGeometry() {
    const pos = [], uv = [], idx = [];
    const quad = (a, b, c, d, u0, v0, u1, v1) => {
      const base = pos.length / 3;
      for (const P of [a, b, c, d]) pos.push(P[0], P[1], P[2]);
      uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    quad([-0.5, 0, 0], [0.5, 0, 0], [0.5, 1, 0], [-0.5, 1, 0], 0, 0, 1, 1);
    quad([0, 0, -0.5], [0, 0, 0.5], [0, 1, 0.5], [0, 1, -0.5], 0, 0, 1, 1);
    // a small flat cap, so a far tree still reads as a tree when seen from above.
    // Realistic cards draw their crown lower than the card top, so this cap would
    // float above the crown; Realistic leaves it out.
    if (!this.style.realistic) quad([-0.26, 0.84, -0.26], [0.26, 0.84, -0.26], [0.26, 0.84, 0.26], [-0.26, 0.84, 0.26], 0.2, 0.62, 0.8, 0.86);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  }

  buildFarTrees(list) {
    if (!this.farMesh) {
      const s = this.style;
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTex: { value: this.treeAtlas() },
          uWind: this.windUniform,
          uFlat: { value: s.paper || s.lowpoly ? 1 : 0 },
          uFogColor: { value: new THREE.Color(s.fog) },
          uFogNear: { value: s.fogNear },
          uFogFar: { value: s.fogFar },
          uHorizon: this.skyLowU,
          uZenith: this.skyHighU,
          uCamPos: this.camPosU,
        },
        vertexShader: `
uniform float uWind;
attribute float aForm;
attribute float aFade;
varying vec2 vUv;
varying vec3 vWPos;
varying float vFog;
varying float vCol;
varying float vShade;
varying float vForm;
varying float vFade;
void main() {
  vFade = aFade;
  vec4 wp = instanceMatrix * vec4(position, 1.0);
  vec3 o = instanceMatrix[3].xyz;
  float amp = max(wp.y, 0.0) * 0.035;
  wp.x += sin(uWind * 1.3 + o.x * 0.55 + o.z * 0.4) * amp;
  wp.z += cos(uWind * 1.1 + o.z * 0.5 + o.x * 0.2) * amp * 0.6;
  vWPos = wp.xyz;
  vec4 mv = viewMatrix * wp;
  vFog = -mv.z;
  float ang = atan(cameraPosition.x - o.x, cameraPosition.z - o.z);
  vCol = ang * 0.63661977;
  vUv = uv;
  vShade = 0.84 + 0.3 * uv.y;
  vForm = aForm;
  gl_Position = projectionMatrix * mv;
}`,
        fragmentShader: this.style.realistic ? `
uniform sampler2D uTex;
uniform vec3 uCamPos;
${SKY_COMMON}
${HAZE_COMMON}
varying vec2 vUv;
varying vec3 vWPos;
varying float vFog;
varying float vCol;
varying float vShade;
varying float vForm;
varying float vFade;
void main() {
  if (vFade <= 0.004) discard;
  float base = mod(vCol, 4.0);
  float i0 = floor(base + 0.5);
  if (i0 > 3.5) i0 -= 4.0;
  float c0 = vForm * 4.0 + i0;
  vec4 c = texture2D(uTex, vec2((c0 + vUv.x) / 16.0, vUv.y));
  if (c.a < 0.5) discard;
  vec3 col = c.rgb * vShade;
  gl_FragColor = vec4(applyHaze(col, vWPos), vFade);
}` : `
uniform sampler2D uTex;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
uniform float uFlat;
varying vec2 vUv;
varying float vFog;
varying float vCol;
varying float vShade;
varying float vForm;
varying float vFade;
void main() {
  float base = mod(vCol, 4.0);
  float i0 = floor(base);
  float w = fract(base);
  float i1 = mod(i0 + 1.0, 4.0);
  float c0 = vForm * 4.0 + i0;
  float c1 = vForm * 4.0 + i1;
  vec4 a = texture2D(uTex, vec2((c0 + vUv.x) / 16.0, vUv.y));
  vec4 b = texture2D(uTex, vec2((c1 + vUv.x) / 16.0, vUv.y));
  vec4 c = mix(a, b, w);
  if (c.a < 0.5) discard;
  vec3 col = c.rgb * mix(vShade, 1.0, uFlat);
  gl_FragColor = vec4(mix(col, uFogColor, smoothstep(uFogNear, uFogFar, vFog)), 1.0);
}`,
        side: THREE.DoubleSide,
        transparent: this.style.realistic,
        depthWrite: true,
      });
      this.farMesh = new THREE.InstancedMesh(this.farTreeGeometry(), mat, 240);
      this.farMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.farMesh.frustumCulled = false;
      this.farMesh.castShadow = false;
      this.farMesh.receiveShadow = false;
      this.farMesh.count = 0;
      this.farMesh.instanceColor = null;
      this.scene.add(this.farMesh);
      this.farForms = new Float32Array(240);
      const attr = new THREE.InstancedBufferAttribute(this.farForms, 1);
      this.farMesh.geometry.setAttribute('aForm', attr);
      this.farFade = new Float32Array(240).fill(1);
      const fattr = new THREE.InstancedBufferAttribute(this.farFade, 1);
      fattr.setUsage(THREE.DynamicDrawUsage);
      this.farMesh.geometry.setAttribute('aFade', fattr);
    }
    this.farLod = this.style.realistic ? [] : null;
    if (!list.length) {
      this.farMesh.count = 0;
      this.farMesh.visible = false;
      return;
    }
    this.farMesh.visible = true;
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    let n = 0;
    for (const it of list) {
      if (n >= 240) break;
      let form = TREE_FORMS.includes(it.form) ? it.form : 'pine';
      if (this.style.realistic && form !== 'wide' && form !== 'pine') form = 'round';
      const s = it.scale || 1;
      const size = this.style.realistic
        ? realTreeSize(form, s)
        : { w: TREE_SIZE[form].w * s, h: TREE_SIZE[form].h * s };
      q.setFromAxisAngle(up, it.rot || 0);
      const pos = new THREE.Vector3(it.x, 0, it.z);
      const scale = new THREE.Vector3(size.w, size.h, size.w);
      let hide = false;
      if (this.style.realistic && it._state) {
        const st = it._state;
        hide = st.mix <= 0.01;
        this.farFade[n] = hide ? 0 : st.mix;
        this.farLod.push({ i: n, state: st, pos, quat: q.clone(), scale, lastMix: hide ? 0 : st.mix });
      } else if (this.farFade) this.farFade[n] = 1;
      m4.compose(pos, q, hide ? new THREE.Vector3(0, 0, 0) : scale);
      this.farMesh.setMatrixAt(n, m4);
      this.farForms[n] = TREE_FORMS.indexOf(form);
      n++;
    }
    this.farMesh.count = n;
    this.farMesh.instanceMatrix.needsUpdate = true;
    this.farMesh.geometry.attributes.aForm.needsUpdate = true;
    if (this.farMesh.geometry.attributes.aFade) this.farMesh.geometry.attributes.aFade.needsUpdate = true;
  }

  // ---- grass -------------------------------------------------------------
  ensureGrassMeshes() {
    const s = this.style;
    if (!this.grass || this.grassStyle !== this.styleKey) {
      for (const mesh of [this.grass, this.flowers]) {
        if (mesh) { this.scene.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose(); }
      }
      // paper has no lights at all, so its grass cards must be unlit too
      const mat = s.paper || s.neon
        ? new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })
        : new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: !s.clay });
      const maxTufts = Math.round(s.grass.count * 1.05);
      this.grass = new THREE.InstancedMesh(tuftGeometry(s), mat, maxTufts);
      // create the colour buffer now, so the shader is compiled with it
      this.grass.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(maxTufts * 3).fill(1), 3);
      this.grass.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.grass.frustumCulled = false;
      this.grass.count = 0;
      const fmat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: true });
      // spring patches add flowers, so the buffer holds nearly twice as many
      const maxFlowers = Math.round(s.grass.flowerCount * 2.2);
      this.flowers = new THREE.InstancedMesh(flowerGeometry(), fmat, maxFlowers);
      this.flowers.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(maxFlowers * 3).fill(1), 3);
      this.flowers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.flowers.frustumCulled = false;
      this.flowers.count = 0;
      this.scene.add(this.grass, this.flowers);
      this.grass.castShadow = false;
      this.grassStyle = this.styleKey;
      this.grassDirty = true;
    }
  }

  rebuildGrass(world) {
    this.ensureGrassMeshes();
    const s = this.style;
    const cap = Math.round(s.grass.count * this.quality);
    const fcap = Math.round(s.grass.flowerCount * this.quality);
    const radius = s.grass.radius;
    const cx = this.target.x, cz = this.target.z;
    // cells are counted in world space, so the grass runs across tile edges
    const c0x = Math.floor((cx - radius + HALF) / CELL), c0z = Math.floor((cz - radius + HALF) / CELL);
    const c1x = Math.floor((cx + radius + HALF) / CELL), c1z = Math.floor((cz + radius + HALF) / CELL);
    const tufts = [];
    const flowers = [];
    let tries = 0;
    const maxTries = 24000;
    const rnd = (i) => {
      const v = Math.sin(i * 12.9898) * 43758.5453;
      return v - Math.floor(v);
    };
    for (let gz = c0z; gz <= c1z && tries < maxTries; gz += 1) {
      for (let gx = c0x; gx <= c1x && tries < maxTries; gx += 2) {
        tries++;
        const wx = (gx + 0.5) * CELL - HALF, wz = (gz + 0.5) * CELL - HALF;
        const d = Math.hypot(wx - cx, wz - cz);
        if (d > radius) continue;
        const id = world.cell(wx, wz);
        // a cell with no ground yet is grass, the same as the ground shader draws
        if (id !== SURF.GRASS && id !== SURF.FLOWER && id !== SURF.VOID) continue;
        const r = rnd(gx * 7 + gz * 13);
        if (r > 0.55) continue; // thin it out for a natural look
        const sv = world.seasonAt(wx, wz);
        const sid = sv & 3, samt = (sv >> 2) / 63;
        // winter thins the grass. The thinning is dithered by cell, so the edge
        // of a patch fades out instead of showing rings.
        if (sid === 2 && r > 0.26 && rnd(gx * 5 + gz * 9) < samt * 0.8) continue;
        const jx = wx + (rnd(gx + gz) - 0.5) * CELL * 1.4;
        const jz = wz + (rnd(gx - gz) - 0.5) * CELL * 1.4;
        const jid = world.cell(jx, jz);
        if (jid !== SURF.GRASS && jid !== SURF.FLOWER && jid !== SURF.VOID) continue; // keep blades on ground
        // grass and flowers take the look of the tile under them, so a map
        // that mixes styles keeps each patch's own colours
        const sk = normalizeStyleKey(world.tileAt(jx, jz).styleKey || this.styleKey);
        if (tufts.length < cap) tufts.push([jx, jz, r, sid, samt, rnd(gx * 11 + gz * 17), sk]);
        if (id === SURF.FLOWER && flowers.length < fcap) flowers.push([wx, wz, r, sk]);
        // spring: more small flowers than the map normally has
        if (sid === 3 && samt > 0.3 && rnd(gx * 3 + gz * 5) < 0.5 && flowers.length < fcap * 1.9) {
          flowers.push([wx + (rnd(gx + 3) - 0.5) * CELL * 2, wz + (rnd(gz + 7) - 0.5) * CELL * 2, r, sk]);
        }
      }
    }
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const col = new THREE.Color();
    const tint = new THREE.Color();
    for (let i = 0; i < tufts.length; i++) {
      const [x, z, r, sid, samt, dq, sk] = tufts[i];
      const ts = ART[sk] || s;
      const leaf = ts.grassLeaf || ts.leaf;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r * Math.PI);
      const sc = 0.8 + r * 0.6;
      m4.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(sc, sc, sc));
      this.grass.setMatrixAt(i, m4);
      col.set(styleColour(leaf[i % leaf.length], sk));
      col.offsetHSL(0, 0, (r - 0.5) * 0.12);
      // a tuft takes the season of the patch it stands in. Which tufts change
      // is dithered by cell, so the rim of a patch melts into the grass beside
      // it instead of drawing a ring.
      if (sid && samt > 0.04 && samt > dq) {
        tint.set(styleColour(SEASON_TUFT[sid], sk));
        col.lerp(tint, 1);
      }
      this.grass.setColorAt(i, col);
    }
    this.grass.count = tufts.length;
    this.grass.instanceMatrix.needsUpdate = true;
    if (this.grass.instanceColor) this.grass.instanceColor.needsUpdate = true;

    const petals = ['#f2e06a', '#e2637a', '#f4f1e6', '#b07de0', '#f0913f'];
    for (let i = 0; i < flowers.length; i++) {
      const [x, z, r, sk] = flowers[i];
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r * 6.28);
      m4.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(1, 1, 1));
      this.flowers.setMatrixAt(i, m4);
      col.set(styleColour(petals[i % petals.length], sk));
      this.flowers.setColorAt(i, col);
    }
    this.flowers.count = flowers.length;
    this.flowers.instanceMatrix.needsUpdate = true;
    if (this.flowers.instanceColor) this.flowers.instanceColor.needsUpdate = true;
    this.grassDirty = false;
    this.flowerCount = flowers.length;
    this.tuftCount = tufts.length;
  }

  // ---- ground ------------------------------------------------------------
  // The tiles keep their own textures now. A paint stroke marks its tile dirty
  // and the next frame updates just that tile.
  syncCells(world) {
    this.grassDirty = true;
  }

  collectFar() {
    const out = [];
    for (const tv of this.tileViews.values()) {
      if (tv.far) for (const it of tv.far) out.push(it);
    }
    return out;
  }

  collectNear() {
    const out = [];
    for (const tv of this.tileViews.values()) {
      if (tv.lodMeshes && tv.lodMeshes.length) {
        for (const lm of tv.lodMeshes) {
          for (const c of lm.caps) if (c.state.builtReal) out.push({ ...c.ref, _style: 'realistic' });
        }
      } else if (tv.near) for (const it of tv.near) out.push(it);
    }
    return out;
  }

  // Swap only the triangle index of one tile after a Realistic tree changes
  // between real geometry and its far card. No vertices, light or saves move.
  rebuildTileLodIndex(tv) {
    for (const lm of tv.lodMeshes || []) {
      let n = lm.baseIdx.length;
      for (const c of lm.caps) if (c.state.builtReal) n += c.idx.length;
      const arr = new Uint32Array(n);
      arr.set(lm.baseIdx, 0);
      let off = lm.baseIdx.length;
      for (const c of lm.caps) {
        if (!c.state.builtReal) continue;
        arr.set(c.idx, off);
        off += c.idx.length;
      }
      lm.solid.geometry.setIndex(new THREE.BufferAttribute(arr, 1));
    }
  }

  // Realistic near/far tree switch with a short overlap. A tree keeps the far
  // card while its real mesh appears under the opaque card; the card then
  // fades over TREE_FADE_DIST of camera travel. Walking away fades the card in
  // over the real tree first, and only then drops the real mesh.
  updateTreeLod() {
    const cp = this.camera.position;
    const nearReal = this.nearTrees || Math.max(15, this.dist * 0.95);
    const camStep = this.fadeCam ? Math.hypot(cp.x - this.fadeCam.x, cp.z - this.fadeCam.z) : 0;
    if (!this.fadeCam) this.fadeCam = new THREE.Vector3();
    this.fadeCam.copy(cp);
    const dm = camStep / TREE_FADE_DIST;
    const seen = new Set();
    let lodChanged = false;
    for (const tv of this.tileViews.values()) {
      const lms = tv.lodMeshes;
      if (!lms || !lms.length) continue;
      let idxDirty = false;
      for (const lm of lms) {
        for (const c of lm.caps) {
          const st = c.state;
          if (seen.has(st)) continue;
          seen.add(st);
          const it = c.ref;
          const inNear = Math.hypot(it.x - cp.x, it.z - cp.z) <= nearReal;
          if (st.mix !== st.target && dm > 0) {
            st.mix = st.target > st.mix ? Math.min(st.target, st.mix + dm) : Math.max(st.target, st.mix - dm);
          }
          if (!st.builtReal && inNear) {
            st.builtReal = true; st.mix = 1; st.target = 0;
            idxDirty = true; lodChanged = true;
          } else if (st.builtReal) {
            if (inNear) st.target = 0;
            else {
              st.target = 1;
              if (st.mix >= 0.999) { st.builtReal = false; idxDirty = true; lodChanged = true; }
            }
          } else st.target = 1;
        }
      }
      if (idxDirty) this.rebuildTileLodIndex(tv);
    }
    if (lodChanged) this.leafDirty = true;
  }

  updateFarCards() {
    const lod = this.farLod;
    if (!this.style.realistic || !lod || !this.farMesh) return;
    const zero = new THREE.Vector3(0, 0, 0);
    const m4 = new THREE.Matrix4();
    let attrs = false;
    for (const e of lod) {
      const mix = e.state.mix;
      const hidden = mix <= 0.01;
      const wasHidden = e.lastMix <= 0.01;
      if (!wasHidden && hidden) {
        m4.compose(e.pos, e.quat, zero);
        this.farMesh.setMatrixAt(e.i, m4);
        this.farFade[e.i] = 0;
        e.lastMix = mix; attrs = true;
      } else if (hidden) {
        if (mix !== e.lastMix) { this.farFade[e.i] = 0; e.lastMix = mix; attrs = true; }
      } else if (wasHidden || Math.abs(mix - e.lastMix) > 0.001) {
        if (wasHidden) {
          m4.compose(e.pos, e.quat, e.scale);
          this.farMesh.setMatrixAt(e.i, m4);
        }
        this.farFade[e.i] = mix;
        e.lastMix = mix; attrs = true;
      }
    }
    if (attrs) {
      this.farMesh.instanceMatrix.needsUpdate = true;
      const fa = this.farMesh.geometry.attributes.aFade;
      if (fa) fa.needsUpdate = true;
    }
  }

  // Cut-out leaf cards for near Realistic trees: a small alpha-cut leaf clump
  // built from the leaf tile. They sit on the crown outline and add no vertices
  // to the tile mesh, so baked light and old saves keep the same vertex count.
  leafCardTexture() {
    if (this.leafCardTex) return this.leafCardTex;
    const S = 128;
    const mask = document.createElement('canvas'); mask.width = mask.height = S;
    const m = mask.getContext('2d');
    m.fillStyle = '#fff';
    const leaf = (x, y, len, wid, ang) => {
      m.save(); m.translate(x, y); m.rotate(ang);
      m.beginPath(); m.moveTo(len * 0.5, 0);
      m.quadraticCurveTo(len * 0.1, wid, -len * 0.5, 0);
      m.quadraticCurveTo(len * 0.1, -wid, len * 0.5, 0);
      m.fill(); m.restore();
    };
    for (let i = 0; i < 30; i++) {
      const ang = i * 2.39996;
      const r = (i % 5) * 7.2 + 7;
      leaf(64 + Math.cos(ang) * r * 0.9, 64 + Math.sin(ang) * r * 0.9, 21 + (i % 3) * 6, 5.5 + (i % 2) * 2, ang + 0.8);
    }
    for (let i = 0; i < 8; i++) leaf(64 + Math.cos(i * 1.7) * 8, 64 + Math.sin(i * 1.7) * 8, 24, 7, i * 0.9);
    const src = document.createElement('canvas'); src.width = src.height = S;
    const sc = src.getContext('2d');
    const img = this.realTexU && this.realTexU.uTexLeaf && this.realTexU.uTexLeaf.value && this.realTexU.uTexLeaf.value.image;
    if (img && img.width > 32) sc.drawImage(img, 0, 0, S, S);
    else {
      const gr = sc.createLinearGradient(0, 0, S, S);
      gr.addColorStop(0, '#6b9a55'); gr.addColorStop(1, '#3d6438');
      sc.fillStyle = gr; sc.fillRect(0, 0, S, S);
    }
    const sp = sc.getImageData(0, 0, S, S).data;
    const md = m.getImageData(0, 0, S, S).data;
    const out = document.createElement('canvas'); out.width = out.height = S;
    const oc = out.getContext('2d'); const od = oc.createImageData(S, S);
    for (let i = 0; i < S * S; i++) {
      const g = sp[i * 4 + 1];
      const f = Math.min(1.16, 0.52 + (g / 255) * 1.20) / 1.16;
      const v = Math.max(0, Math.min(255, Math.round(f * 255)));
      od.data[i * 4] = v; od.data[i * 4 + 1] = v; od.data[i * 4 + 2] = v;
      od.data[i * 4 + 3] = md[i * 4 + 3];
    }
    oc.putImageData(od, 0, 0);
    const tex = new THREE.CanvasTexture(out);
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    this.leafCardTex = tex;
    return tex;
  }

  buildLeafCards() {
    if (!this.leafMesh) {
      const mat = new THREE.MeshLambertMaterial({ map: this.leafCardTexture(), alphaTest: 0.4, side: THREE.DoubleSide, fog: false });
      const wind = this.windUniform;
      const hzCam = this.camPosU, hzLow = this.skyLowU, hzHigh = this.skyHighU;
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uWind = wind;
        shader.uniforms.uCamPos = hzCam;
        shader.uniforms.uHorizon = hzLow;
        shader.uniforms.uZenith = hzHigh;
        shader.vertexShader = 'uniform float uWind;\nvarying vec3 vHazePos;\n' + shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
#ifdef USE_INSTANCING
  vec3 iw = instanceMatrix[3].xyz;
  float ph = iw.x * 0.45 + iw.z * 0.32;
  transformed.x += sin(uWind * 1.35 + ph) * 0.055;
  transformed.z += cos(uWind * 1.05 + ph * 1.3) * 0.035;
  vHazePos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
#else
  vHazePos = (modelMatrix * vec4(transformed, 1.0)).xyz;
#endif`,
        );
        shader.fragmentShader = 'uniform vec3 uCamPos;\nvarying vec3 vHazePos;\n' + SKY_COMMON + '\n' + HAZE_COMMON + '\n' + shader.fragmentShader.replace(
          '#include <fog_fragment>',
          'gl_FragColor.rgb = applyHaze(gl_FragColor.rgb, vHazePos);',
        );
      };
      mat.customProgramCacheKey = () => 'realLeafCutoutHaze';
      this.leafMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, 240);
      this.leafMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.leafMesh.frustumCulled = false;
      this.leafMesh.castShadow = false;
      this.leafMesh.receiveShadow = false;
      this.leafMesh.count = 0;
      this.scene.add(this.leafMesh);
    } else {
      const tex = this.leafCardTexture();
      if (this.leafMesh.material.map !== tex) { this.leafMesh.material.map = tex; this.leafMesh.material.needsUpdate = true; }
    }
    const list = this.collectNear();
    if (!list.length) { this.leafMesh.count = 0; this.leafMesh.visible = false; return; }
    this.leafMesh.visible = true;
    const pal = (this.style.leaf || ['#64855b', '#769668', '#55754e']).map((h) => {
      const c = styleColour(h, 'realistic');
      const r = parseInt(c.slice(1, 3), 16), g = parseInt(c.slice(3, 5), 16), b = parseInt(c.slice(5, 7), 16);
      return new THREE.Color().setRGB((r / 255) * 0.66 * 0.80, (g / 255) * 0.96 * 0.80, (b / 255) * 0.50 * 0.80);
    });
    let n = 0;
    const pos = new THREE.Vector3(), scl = new THREE.Vector3(), q = new THREE.Quaternion(), e = new THREE.Euler(), m4 = new THREE.Matrix4();
    for (const it of list) {
      if (n >= 236) break;
      let form = it.form || 'round';
      if (form !== 'wide' && form !== 'pine') form = 'round';
      const s = it.scale || 1;
      const size = realTreeSize(form, s);
      const seed = it.seed || 0;
      const rnd = (k) => {
        const v = Math.sin(it.x * 12.9898 + it.z * 78.233 + seed * 37.719 + k * 19.19) * 43758.5453;
        return v - Math.floor(v);
      };
      const cfg = form === 'wide'
        ? { n: 7, cy: size.h * 0.74, rx: size.w * 0.42, ry: 1.12 * s, cw: size.w * 0.38, ch: size.h * 0.25 }
        : form === 'pine'
          ? { n: 4, cy: size.h * 0.76, rx: size.w * 0.36, ry: 0.62 * s, cw: size.w * 0.58, ch: size.h * 0.30 }
          : { n: 6, cy: size.h * 0.73, rx: size.w * 0.38, ry: 0.90 * s, cw: size.w * 0.36, ch: size.h * 0.25 };
      for (let j = 0; j < cfg.n; j++) {
        const a = (j / cfg.n) * Math.PI * 2 + rnd(j * 3 + 1) * 0.5 + (it.rot || 0);
        const rr = 0.68 + rnd(j * 3 + 2) * 0.12;
        pos.set(it.x + Math.cos(a) * cfg.rx * rr, cfg.cy + (j % 2 ? 0.18 : -0.08) * cfg.ry + (rnd(j * 3 + 3) - 0.5) * 0.35 * cfg.ry, it.z + Math.sin(a) * cfg.rx * rr);
        e.set((rnd(j + 11) - 0.5) * 0.35, Math.PI / 2 - a, (rnd(j + 17) - 0.5) * 0.3, 'YXZ');
        q.setFromEuler(e);
        scl.set(cfg.cw * (0.9 + rnd(j + 23) * 0.25), cfg.ch * (0.9 + rnd(j + 29) * 0.25), 1);
        m4.compose(pos, q, scl);
        this.leafMesh.setMatrixAt(n, m4);
        this.leafMesh.setColorAt(n, pal[Math.floor(rnd(j + 31) * 3) % 3]);
        n++;
        if (n >= 236) break;
      }
      if (n < 236) {
        e.set(-Math.PI / 2 + (rnd(41) - 0.5) * 0.2, rnd(43) * Math.PI * 2, (rnd(47) - 0.5) * 0.2, 'YXZ');
        q.setFromEuler(e);
        scl.set(cfg.rx * 1.40, cfg.rx * 1.12, 1);
        pos.set(it.x + (rnd(51) - 0.5) * 0.3 * s, cfg.cy + cfg.ry * 0.78 + (rnd(53) - 0.5) * 0.15 * s, it.z + (rnd(57) - 0.5) * 0.3 * s);
        m4.compose(pos, q, scl);
        this.leafMesh.setMatrixAt(n, m4);
        this.leafMesh.setColorAt(n, pal[Math.floor(rnd(59) * 3) % 3]);
        n++;
      }
    }
    this.leafMesh.count = n;
    this.leafMesh.instanceMatrix.needsUpdate = true;
    if (this.leafMesh.instanceColor) this.leafMesh.instanceColor.needsUpdate = true;
  }

  // ---- camera ------------------------------------------------------------
  updateCamera() {
    if (this.follow) {
      // behind and low, over the shoulder of the walking body.
      // wc.el is the look angle: + looks down, - looks up.
      const wc = this.walkCam;
      const px = this.target.x, pz = this.target.z;
      const py = this.follow.pos ? this.follow.pos.y : 0;
      const fx = Math.sin(wc.yaw), fz = Math.cos(wc.yaw);
      const rx = -fz, rz = fx;
      // the camera body stays above the ground; the look angle can go further
      // up so pushing the camera stick up really looks up at the sky and roofs
      const elPos = Math.max(-0.22, Math.min(1.05, wc.el));
      const hor = wc.dist * Math.cos(elPos);
      let cx = px - fx * hor + rx * wc.shoulder;
      let cz = pz - fz * hor + rz * wc.shoulder;
      let cy = py + wc.eyeY + wc.dist * Math.sin(elPos);
      // never under the ground or deck the player stands on
      if (cy < py + wc.minY) cy = py + wc.minY;
      // never inside the body column
      const bx = cx - px, bz = cz - pz;
      const bd = Math.hypot(bx, bz);
      if (cy < 1.2 && bd < 0.6) {
        const k = 0.6 / Math.max(bd, 0.001);
        cx = px + bx * k;
        cz = pz + bz * k;
      }
      this.camera.position.set(cx, cy, cz);
      const ce = Math.cos(wc.el);
      this.camera.lookAt(cx + fx * ce * 4, cy - Math.sin(wc.el) * 4, cz + fz * ce * 4);
    } else {
      const sp = Math.sin(this.phi), cp = Math.cos(this.phi);
      this.camera.position.set(
        this.target.x + this.dist * sp * Math.sin(this.theta),
        this.target.y + this.dist * cp,
        this.target.z + this.dist * sp * Math.cos(this.theta),
      );
      if (this.camera.position.y < 1.2) this.camera.position.y = 1.2;
      this.camera.lookAt(this.target);
    }
    // keep the one shadow light tight around the view. Realistic uses the
    // same sun direction as the bake; other styles keep their old light.
    if (this.styleKey === 'realistic') {
      this.sun.position.set(this.target.x + SUN_DIR.x * 24, SUN_DIR.y * 24, this.target.z + SUN_DIR.z * 24);
    } else {
      this.sun.position.set(this.target.x - 12, 24, this.target.z + 10);
    }
    this.sun.target.position.copy(this.target);
    this.sun.target.updateMatrixWorld();
    // the fill light comes from the opposite side
    this.fill.position.set(this.target.x + 13, 17, this.target.z - 12);
    this.fill.target.position.copy(this.target);
    this.fill.target.updateMatrixWorld();
  }

  // Drag on empty screen in Walk mode: drag right looks right, drag up looks up.
  // yaw grows counter-clockwise, so a right turn is yaw minus.
  walkLook(dx, dy) {
    this.walkCam.yaw -= dx * 0.0052;
    this.walkCam.el = Math.max(this.walkElMin, Math.min(this.walkElMax, this.walkCam.el + dy * 0.0042));
  }

  // Right camera stick in Walk mode. x > 0 = push right (view turns right),
  // y > 0 = push up (view looks up). Never inverted.
  walkStickLook(x, y, dt) {
    const dz = (v) => (Math.abs(v) < 0.08 ? 0 : (v - Math.sign(v) * 0.08) / 0.92);
    const cx = dz(x), cy = dz(y);
    if (!cx && !cy) return;
    const wc = this.walkCam;
    wc.yaw -= cx * 2.4 * dt;
    wc.el = Math.max(this.walkElMin, Math.min(this.walkElMax, wc.el - cy * 1.8 * dt));
  }

  orbit(dx, dy) {
    this.theta -= dx * 0.006;
    this.phi = Math.max(0.22, Math.min(1.36, this.phi + dy * 0.005));
  }

  // Spin the world around the point we look at. Used by the two-finger twist
  // and by the right mouse drag.
  twist(radians) {
    this.theta += radians;
  }

  pan(dx, dy) {
    const scale = this.dist * 0.0016;
    const cosT = Math.cos(this.theta), sinT = Math.sin(this.theta);
    this.target.x -= (dx * cosT + dy * sinT) * scale;
    this.target.z += (dx * sinT - dy * cosT) * scale;
    this.clampTarget();
  }

  // The map is endless: the camera may go anywhere. There is no re-centring and
  // no snap, so the tile under the camera never jumps.
  clampTarget() {
    const lim = 100000;
    this.target.x = Math.max(-lim, Math.min(lim, this.target.x));
    this.target.z = Math.max(-lim, Math.min(lim, this.target.z));
  }

  zoom(delta) {
    this.dist = Math.max(6, Math.min(58, this.dist * (1 + delta)));
  }

  // Camera ray through a screen point, for building and window picking.
  ray(ndcX, ndcY) {
    const rc = new THREE.Raycaster();
    rc.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const o = rc.ray.origin, d = rc.ray.direction;
    return { x0: o.x, y0: o.y, z0: o.z, dx: d.x, dy: d.y, dz: d.z };
  }

  // World point -> screen pixel, for the window test hook.
  project(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    const r = this.canvas.getBoundingClientRect();
    return [(v.x + 1) / 2 * r.width + r.left, (1 - v.y) / 2 * r.height + r.top, v.z];
  }

  groundPoint(ndcX, ndcY) {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const o = ray.ray.origin, d = ray.ray.direction;
    if (Math.abs(d.y) < 1e-5) return null;
    const t = -o.y / d.y;
    if (t <= 0) return null;
    const x = o.x + d.x * t, z = o.z + d.z * t;
    // the map is endless: any point on the ground is a point in some tile
    if (Math.abs(x) > 100000 || Math.abs(z) > 100000) return null;
    return [x, z];
  }

  // Mark a spot with the soft red-grey ring: it fades in, then fades away.
  showTaken(x, z) {
    const r = Math.max(0.28, Math.min(1.5, this.dist * 0.04));
    this.takenRing.position.set(x, 0.09, z);
    this.takenRing.scale.set(r, 1, r);
    this.takenRing.visible = true;
    this.takenT = 0;
  }

  render(world, dt) {
    this.time += dt;
    this.windUniform.value = this.time;
    if (this.takenT >= 0) {
      this.takenT += dt;
      const t = this.takenT;
      const a = t < 0.1 ? t / 0.1 : Math.pow(Math.max(0, 1 - (t - 0.1) / 1.05), 1.15);
      this.takenRing.material.opacity = 0.9 * a;
      if (t >= 1.15) { this.takenT = -1; this.takenRing.visible = false; }
    }
    this.updateCamera();
    this.camPosU.value.copy(this.camera.position);
    // load the tiles around the camera, drop the ones that scrolled away
    this.syncWorld(world);
    if (this.styleKey === 'realistic') this.updateTreeLod();
    const moved = Math.hypot(this.target.x - this.builtAt.x, this.target.z - this.builtAt.z);
    const camMoved = this.builtAtCam ? Math.hypot(this.camera.position.x - this.builtAtCam.x, this.camera.position.z - this.builtAtCam.z) : 0;
    if (this.grassDirty || moved > 2.5) {
      this.rebuildGrass(world);
      this.builtAt.copy(this.target);
    }
    if (this.farDirty || moved > 5 || camMoved > 7) {
      this.buildFarTrees(this.collectFar());
      if (this.styleKey === 'realistic') { this.buildLeafCards(); this.leafDirty = false; }
      if (!this.builtAtCam) this.builtAtCam = new THREE.Vector3();
      this.builtAtCam.copy(this.camera.position);
      this.farDirty = false;
    }
    if (this.styleKey === 'realistic') {
      if (this.leafDirty) { this.buildLeafCards(); this.leafDirty = false; }
      this.updateFarCards();
    }
    this.styleUniforms.uTime.value = this.time;
    for (const tv of this.tileViews.values()) tv.mat.uniforms.uTime.value = this.time;
    const sel = this.styleSel;
    if (sel && sel.item) {
      const t = sel.tile || world.tileAt(sel.item.x, sel.item.z);
      if (t && t.items && t.items.includes(sel.item)) {
        this.styleRing.position.set(sel.item.x, 0.07, sel.item.z);
        this.styleRing.visible = true;
      } else {
        this.styleRing.visible = false;
        this.styleSel = null;
      }
    } else {
      this.styleRing.visible = false;
    }
    if (this.skyDome.visible) this.skyDome.position.copy(this.camera.position);
    // the old real-time shadow catcher follows the camera, one tile at a time,
    // but a fully baked Realistic view uses only the baked ground shadows
    const shadowSoft = this.styleKey === 'chicago' || this.styleKey === 'greywater' || this.styleKey === 'realistic';
    this.shadowCatcher.visible = shadowSoft && !this.groundFullyBaked();
    this.shadowCatcher.position.set(Math.round(this.target.x / WORLD) * WORLD, 0.012, Math.round(this.target.z / WORLD) * WORLD);
    // Realistic draws its shadow map once, then reuses it while the view moves.
    // Redraw only after a tile, light or style change, or when the target has
    // moved more than TREE_SHADOW_STEP. Walk mode uses the same static map.
    this.renderPlayerShadow();
    const sm = this.renderer.shadowMap;
    if (this.styleKey === 'realistic' && this.shadows) {
      sm.autoUpdate = false;
      let redraw = this.shadowDirty;
      this.shadowDirty = false;
      if (!this.shadowAt) {
        this.shadowAt = new THREE.Vector2(this.target.x, this.target.z);
        redraw = true;
      } else if (Math.hypot(this.target.x - this.shadowAt.x, this.target.z - this.shadowAt.y) > TREE_SHADOW_STEP) {
        this.shadowAt.set(this.target.x, this.target.z);
        redraw = true;
      }
      if (redraw || !this.sun.shadow.map) sm.needsUpdate = true;
    } else {
      sm.autoUpdate = true;
      this.shadowAt = null;
    }
    this.renderer.render(this.scene, this.camera);
    this.stats = {
      calls: this.renderer.info.render.calls,
      tris: this.renderer.info.render.triangles,
      tufts: this.tuftCount || 0,
      flowers: this.flowerCount || 0,
    };
  }

  // ---- OBJ export --------------------------------------------------------
  // OBJ export. Every group carries the tile id, and every point is in world
  // units, so a tool can put each piece back at the right spot.
  exportOBJ(world) {
    const lines = ['# Studio world export', '# Units: 1 = one metre', '# Groups are named tile_<tx>_<tz>_<part>'];
    const names = ['void', 'grass', 'cement', 'sidewalk', 'dirt', 'water', 'flowers'];
    let v = 1;
    let count = 0;
    let tiles = 0;
    for (const [key, tv] of this.tileViews) {
      const tile = tv.tile;
      tiles++;
      const tag = 'tile_' + tile.tx + '_' + tile.tz;
      const pos = tv.meshPos || [];
      const idx = tv.meshIdx || [];
      if (pos.length) {
        lines.push(`g ${tag}_solids`);
        for (let i = 0; i < pos.length; i += 3) lines.push(`v ${pos[i].toFixed(3)} ${pos[i + 1].toFixed(3)} ${pos[i + 2].toFixed(3)}`);
        for (let i = 0; i < idx.length; i += 3) lines.push(`f ${idx[i] + v} ${idx[i + 1] + v} ${idx[i + 2] + v}`);
        v += pos.length / 3;
      }
      // ground: one flat quad per run of the same surface along a row, so a
      // lawn is a few quads and not thousands
      for (let s = 1; s < names.length; s++) {
        let started = false;
        for (let cz = 0; cz < N; cz++) {
          let cx = 0;
          while (cx < N) {
            if (tile.cells[cz * N + cx] !== s) { cx++; continue; }
            let end = cx + 1;
            while (end < N && tile.cells[cz * N + end] === s) end++;
            if (!started) { lines.push(`g ${tag}_ground_${names[s]}`); started = true; }
            const x0 = cx * CELL - HALF + tile.ox, z0 = cz * CELL - HALF + tile.oz;
            const x1 = end * CELL - HALF + tile.ox, z1 = z0 + CELL;
            lines.push(`v ${x0.toFixed(3)} 0 ${z0.toFixed(3)}`);
            lines.push(`v ${x1.toFixed(3)} 0 ${z0.toFixed(3)}`);
            lines.push(`v ${x1.toFixed(3)} 0 ${z1.toFixed(3)}`);
            lines.push(`v ${x0.toFixed(3)} 0 ${z1.toFixed(3)}`);
            lines.push(`f ${v} ${v + 1} ${v + 2} ${v + 3}`);
            v += 4;
            count++;
            cx = end;
          }
        }
      }
    }
    return { text: lines.join('\n'), groundQuads: count, tiles };
  }
}
