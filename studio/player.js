// Walk mode player: position, stride-matched gait, and the body.
// The body is the code-built grey mannequin, unless studio/models/player.glb is
// present (Mike's mannequin); then the mesh, skeleton and clips come from GLB.
// Either way the body is scaled to PLAYER_HEIGHT (1.75 m = 0.875 units) and
// its feet rest on the ground.
import * as THREE from './vendor/three.module.js';
import { buildPlaceholder, loadGLB, fitModelToHeight, HIPS_Y, LEG_LEN, PLAYER_HEIGHT, PLACEHOLDER_HEIGHT } from './models.js';

// Studio scale: 1 unit = 2 m. Speeds are in studio units per second.
export const WALK_SPEED = 0.7;
export const RUN_SPEED = 2.2;
// Left stick push zones (0 = centre, 1 = full push):
//   below PUSH_STOP      stop
//   PUSH_STOP..PUSH_WALK slow walk up to WALK_SPEED (half push = walk)
//   PUSH_WALK..PUSH_RUN  smooth change from walk to run
//   PUSH_RUN..1          run at RUN_SPEED
export const PUSH_STOP = 0.15;
export const PUSH_WALK = 0.5;
export const PUSH_RUN = 0.9;

// Leg swing angle (radians from straight down). Stride for one full cycle
// (two steps) = 4 * leg length * sin(swing); the leg length is in world units
// because the body is scaled to PLAYER_HEIGHT.
const WALK_SWING = 0.42;
const RUN_SWING = 0.7;
const TURN_RATE = 12;

export function speedForPush(push) {
  if (push <= PUSH_STOP) return 0;
  if (push < PUSH_WALK) return WALK_SPEED * (push - PUSH_STOP) / (PUSH_WALK - PUSH_STOP);
  if (push < PUSH_RUN) return WALK_SPEED + (RUN_SPEED - WALK_SPEED) * (push - PUSH_WALK) / (PUSH_RUN - PUSH_WALK);
  return RUN_SPEED;
}

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => Math.max(0, Math.min(1, v));

export class Player {
  constructor(view) {
    this.view = view;
    this.scene = view.scene;
    this.group = new THREE.Group();
    this.group.name = 'player';
    this.group.visible = false;
    this.scene.add(this.group);
    this.pos = new THREE.Vector3();
    this.yaw = Math.PI;
    this.speed = 0;
    this.running = false;
    this.runBlend = 0;
    this.phase = 0;
    this.swing = 0;
    this.lean = 0;
    this.kind = 'placeholder';
    this.loaded = false;
    this.tris = 0;
    this.height = PLAYER_HEIGHT;     // world units (0.875 = 1.75 m)
    this.bodyScale = 1;              // scale applied to the body model
    this.legLen = LEG_LEN;           // hip-to-foot length in world units
    this.model = null;
    this.rig = null;
    this.mixer = null;
    this.actions = {};
    this.weights = { Idle: 0, Walking: 0, Running: 0 };
    this.currentClip = '';
    this.clipNames = [];
    this._setupPlaceholder();
    this._loadReal();
  }

  _setupPlaceholder() {
    const p = buildPlaceholder();
    const s = PLAYER_HEIGHT / PLACEHOLDER_HEIGHT;
    p.group.scale.setScalar(s);
    this.rig = p.bones;
    this.mesh = p.mesh;
    this.kind = 'placeholder';
    this.bodyScale = s;
    this.legLen = LEG_LEN * s;
    this.height = PLACEHOLDER_HEIGHT * s;
    this._setModel(p.group, [p.mesh], p.tris);
    this._posePlaceholder(0, 0);
  }

  _setModel(group, meshes, tris) {
    if (this.model) this.group.remove(this.model);
    this.model = group;
    this.meshes = meshes;
    this.tris = tris;
    this.group.add(group);
    this.view.setPlayerMeshes(meshes);
  }

  async _loadReal() {
    const g = await loadGLB('./models/player.glb');
    if (!g) { this.loaded = true; return; }
    const names = g.clips.map((c) => c.name);
    const okClips = names.includes('Walking') || names.includes('Running');
    if (!g.skinned.length || !okClips) {
      console.warn('Studio: models/player.glb needs a skinned mesh and clips named Walking and Running; using the built-in body.');
      this.loaded = true;
      return;
    }
    // drop the placeholder from memory, then use the real mannequin
    if (this.rig && this.model) {
      this.model.traverse((o) => {
        if (o.isMesh) { o.geometry.dispose(); if (o.material) o.material.dispose(); }
      });
    }
    this.rig = null;
    this.kind = 'glb';
    this.clipNames = names;
    // The file may come in at any size: scale it to 1.75 m and set the feet
    // on the ground (y = 0).
    const fit = fitModelToHeight(g.group, PLAYER_HEIGHT);
    this.bodyScale = fit.scale;
    this.height = fit.height || PLAYER_HEIGHT;
    this.sourceHeight = fit.sourceHeight;
    this.footSource = fit.minY;
    this.footOffset = g.group.position.y;
    this.mixer = new THREE.AnimationMixer(g.group);
    const clip = (n) => g.clips.find((c) => c.name === n);
    for (const n of ['Idle', 'Walking', 'Running']) {
      const c = clip(n);
      if (c) this.actions[n] = this.mixer.clipAction(c);
    }
    for (const m of g.skinned) { m.frustumCulled = false; m.castShadow = true; }
    this._setModel(g.group, g.meshes, g.tris);
    // start in the first clip's first pose, not the bind (T) pose
    this.weights = { Idle: 0, Walking: 0, Running: 0 };
    const first = this.actions.Idle || this.actions.Walking || this.actions.Running;
    if (first) {
      const nm = first === this.actions.Idle ? 'Idle' : first === this.actions.Walking ? 'Walking' : 'Running';
      first.reset().setEffectiveWeight(1).play();
      if (!this.actions.Idle) first.timeScale = 0; // hold the first pose when standing still
      this.weights[nm] = 1;
      this.currentClip = nm;
    }
    this.loaded = true;
  }

  // Put the body on the ground at (x, z, y), facing yaw. The map is not touched.
  place(x, z, yaw, y = 0) {
    this.pos.set(x, y || 0, z);
    this.yaw = yaw;
    this.speed = 0;
    this.running = false;
    this.runBlend = 0;
    this.phase = 0;
    this.swing = 0;
    this.lean = 0;
    this.group.position.copy(this.pos);
    this.group.rotation.y = yaw;
    this.group.visible = true;
  }

  hide() { this.group.visible = false; }

  // input: { stick: {x, y}, keys: {x, y} } in camera space (up = +y, right = +x)
  //   stick length 0..1 is how far the left stick is pushed
  //   keys is the keyboard direction (unit)
  // opts: { runLock: left stick run is locked, keyRun: Shift held }
  update(dt, input, camYaw, opts = {}) {
    if (!this.group.visible) return;
    const st = (input && input.stick) || { x: 0, y: 0 };
    const ky = (input && input.keys) || { x: 0, y: 0 };
    let ix = 0, iy = 0, speed = 0;

    const sl = Math.hypot(st.x, st.y);
    const kl = Math.hypot(ky.x, ky.y);
    if (sl >= 0.12) {
      ix = st.x / sl; iy = st.y / sl;
      speed = opts.runLock ? RUN_SPEED : speedForPush(Math.min(1, sl));
    } else if (kl > 0) {
      ix = ky.x / kl; iy = ky.y / kl;
      speed = opts.keyRun ? RUN_SPEED : WALK_SPEED;
    }

    const running = speed > WALK_SPEED + 0.02;
    if (speed > 0) {
      // camera-relative: up the stick is where the camera looks
      const fx = Math.sin(camYaw), fz = Math.cos(camYaw);
      const rx = -fz, rz = fx;
      let dx = fx * iy + rx * ix, dz = fz * iy + rz * ix;
      const dl = Math.hypot(dx, dz) || 1;
      dx /= dl; dz /= dl;
      // turn the body toward the heading
      let d = Math.atan2(dx, dz) - this.yaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      this.yaw += d * Math.min(1, dt * TURN_RATE);
      const nx = this.pos.x + dx * speed * dt;
      const nz = this.pos.z + dz * speed * dt;
      if (opts.blocked) {
        // rails stop a side step; the other axis can still slide along them
        if (!opts.blocked(this.pos.x, this.pos.z, nx, this.pos.z)) this.pos.x = nx;
        if (!opts.blocked(this.pos.x, this.pos.z, this.pos.x, nz)) this.pos.z = nz;
      } else {
        this.pos.x = nx;
        this.pos.z = nz;
      }
    }
    this.speed = speed;
    this.running = running;
    this.runBlend = speed > 0.02 ? clamp01((speed - WALK_SPEED) / (RUN_SPEED - WALK_SPEED)) : 0;
    // Bridge deck and bank landings lift the feet. Ease toward the height so
    // the step up and down is smooth; everywhere else the ground is 0.
    const ground = opts.groundAt ? opts.groundAt(this.pos.x, this.pos.z) : 0;
    const rate = ground > this.pos.y ? 16 : 13;
    this.pos.y += (ground - this.pos.y) * (1 - Math.exp(-dt * rate));
    if (Math.abs(ground - this.pos.y) < 0.002) this.pos.y = ground;
    this.group.position.copy(this.pos);
    this.group.rotation.y = this.yaw;
    if (this.kind === 'glb') this._animateGlb(dt, speed);
    else this._posePlaceholder(dt, speed);
  }

  // ---- code-driven placeholder gait ---------------------------------------
  _posePlaceholder(dt, speed) {
    const rig = this.rig;
    if (!rig) return;
    const moving = speed > 0.02;
    const rb = this.runBlend;
    const targetSwing = moving ? lerp(WALK_SWING, RUN_SWING, rb) : 0;
    const k = Math.min(1, dt * 10);
    this.swing += (targetSwing - this.swing) * k;
    // Phase follows the distance walked over the stride, so footfalls land
    // where the body arrives and the feet do not slide. legLen is in world
    // units, so the stride matches the scaled body.
    const stride = 4 * this.legLen * Math.sin(Math.max(0.02, this.swing));
    if (moving) this.phase += (speed * dt) / stride * Math.PI * 2;
    const amp = this.swing;
    const s = Math.sin(this.phase);
    const targetLean = moving ? lerp(0.05, 0.2, rb) : 0;
    this.lean += (targetLean - this.lean) * Math.min(1, dt * 8);
    const armDown = lerp(1.32, 1.22, rb);
    const armSwing = amp * 0.85;
    // keep the lowest foot on the ground: hips drop as the legs spread
    rig.hips.position.y = HIPS_Y - LEG_LEN * (1 - Math.cos(amp * Math.abs(s)));
    rig.spine.rotation.x = this.lean;
    rig.head.rotation.x = -this.lean * 0.6;
    rig.armL.rotation.set(-s * armSwing, 0, -armDown);
    rig.armR.rotation.set(s * armSwing, 0, armDown);
    rig.legL.rotation.x = s * amp;
    rig.legR.rotation.x = -s * amp;
  }

  // ---- mannequin clips (Walking / Running, optional Idle) ------------------
  // Walking and Running blend by weight as the speed rises from walk to run.
  _animateGlb(dt, speed) {
    if (!this.mixer) return;
    const A = this.actions;
    const idle = A.Idle, walk = A.Walking, run = A.Running;
    const moving = speed > 0.02;
    const rb = this.runBlend;
    const want = { Idle: 0, Walking: 0, Running: 0 };
    let main;
    if (!moving) {
      if (idle) { want.Idle = 1; main = 'Idle'; }
      else if (walk) { want.Walking = 1; main = 'Walking'; }
      else if (run) { want.Running = 1; main = 'Running'; }
    } else if (walk && run) {
      want.Walking = 1 - rb; want.Running = rb;
      main = rb > 0.5 ? 'Running' : 'Walking';
    } else if (run && (!walk || rb > 0.5)) { want.Running = 1; main = 'Running'; }
    else if (walk) { want.Walking = 1; main = 'Walking'; }
    else if (run) { want.Running = 1; main = 'Running'; }
    if (!main) return;
    const k = Math.min(1, dt * 12);
    for (const n of ['Idle', 'Walking', 'Running']) {
      const a = A[n];
      if (!a) continue;
      const w = want[n];
      const cur = this.weights[n] || 0;
      let nw = cur + (w - cur) * k;
      if (Math.abs(nw - w) < 0.002) nw = w;
      this.weights[n] = nw;
      if (w > 0 && !a.isRunning()) a.reset().play();
      if (nw <= 0.002 && w === 0) {
        if (a.isRunning()) a.stop();
        a.setEffectiveWeight(0);
        continue;
      }
      a.enabled = true;
      a.setEffectiveWeight(nw);
    }
    if (idle) idle.timeScale = 1;
    // no Idle clip: hold the last step pose when standing still
    if (walk) walk.timeScale = moving ? Math.max(0.4, Math.min(1.3, speed / WALK_SPEED)) : 0;
    if (run) run.timeScale = moving ? Math.max(0.4, Math.min(1, speed / RUN_SPEED)) : 1;
    this.currentClip = main;
    this.mixer.update(dt);
  }
}
