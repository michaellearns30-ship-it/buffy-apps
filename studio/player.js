// Walk mode player: position, stride-matched gait, and the body.
// The body is the code-built grey mannequin, unless studio/models/player.glb is
// present (Mike's mannequin); then the mesh, skeleton and clips come from GLB.
import * as THREE from './vendor/three.module.js';
import { buildPlaceholder, loadGLB, HIPS_Y, LEG_LEN } from './models.js';

// Studio scale: 1 unit = 2 m. Speeds are in studio units per second.
export const WALK_SPEED = 0.7;
export const RUN_SPEED = 2.2;
// Leg swing angle (radians from straight down). Stride for one full cycle
// (two steps) = 4 * leg length * sin(swing): walk 1.40 units, run 2.00 units.
const WALK_SWING = 0.42;
const RUN_SWING = 0.62;
const WALK_STRIDE = 4 * LEG_LEN * Math.sin(WALK_SWING);
const RUN_STRIDE = 4 * LEG_LEN * Math.sin(RUN_SWING);
const TURN_RATE = 12;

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
    this.phase = 0;
    this.swing = 0;
    this.lean = 0;
    this.kind = 'placeholder';
    this.loaded = false;
    this.tris = 0;
    this.model = null;
    this.rig = null;
    this.mixer = null;
    this.actions = {};
    this.currentClip = '';
    this.clipNames = [];
    this._setupPlaceholder();
    this._loadReal();
  }

  _setupPlaceholder() {
    const p = buildPlaceholder();
    this.rig = p.bones;
    this.mesh = p.mesh;
    this.kind = 'placeholder';
    this._setModel(p.group, [p.mesh], p.tris);
    this._posePlaceholder(0, 0, false);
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
    this.mixer = new THREE.AnimationMixer(g.group);
    const clip = (n) => g.clips.find((c) => c.name === n);
    for (const n of ['Idle', 'Walking', 'Running']) {
      const c = clip(n);
      if (c) this.actions[n] = this.mixer.clipAction(c);
    }
    for (const m of g.skinned) { m.frustumCulled = false; m.castShadow = true; }
    this._setModel(g.group, g.meshes, g.tris);
    const first = this.actions.Idle || this.actions.Walking || this.actions.Running;
    if (first) {
      first.reset().setEffectiveWeight(1).play();
      first.paused = true; // standing still: hold the first pose, not a T-pose
      this.currentClip = first === this.actions.Idle ? 'Idle' : first === this.actions.Walking ? 'Walking' : 'Running';
    }
    this.loaded = true;
  }

  // Put the body on the ground at (x, z), facing yaw. The map is not touched.
  place(x, z, yaw) {
    this.pos.set(x, 0, z);
    this.yaw = yaw;
    this.speed = 0;
    this.running = false;
    this.phase = 0;
    this.swing = 0;
    this.lean = 0;
    this.group.position.copy(this.pos);
    this.group.rotation.y = yaw;
    this.group.visible = true;
  }

  hide() { this.group.visible = false; }

  update(dt, input, camYaw, runHeld) {
    if (!this.group.visible) return;
    let ix = input.x || 0, iy = input.y || 0;
    const len = Math.hypot(ix, iy);
    let mag = 1;
    if (len < 0.12) { mag = 0; ix = 0; iy = 0; }
    else if (len > 1) { ix /= len; iy /= len; }
    else mag = Math.min(1, len / 0.85);

    let speed = 0, running = false;
    if (mag > 0) {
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
      running = !!runHeld;
      speed = (running ? RUN_SPEED : WALK_SPEED) * mag;
      this.pos.x += dx * speed * dt;
      this.pos.z += dz * speed * dt;
    }
    this.speed = speed;
    this.running = running;
    this.pos.y = 0; // the ground is flat this pass
    this.group.position.copy(this.pos);
    this.group.rotation.y = this.yaw;
    if (this.kind === 'glb') this._animateGlb(dt, running, speed);
    else this._posePlaceholder(dt, speed, running);
  }

  // ---- code-driven placeholder gait ---------------------------------------
  _posePlaceholder(dt, speed, running) {
    const rig = this.rig;
    if (!rig) return;
    const moving = speed > 0.02;
    const targetSwing = moving ? (running ? RUN_SWING : WALK_SWING) : 0;
    const k = Math.min(1, dt * 10);
    this.swing += (targetSwing - this.swing) * k;
    // Phase follows the distance walked over the stride, so footfalls land
    // where the body arrives and the feet do not slide.
    const stride = 4 * LEG_LEN * Math.sin(Math.max(0.02, this.swing));
    if (moving) this.phase += (speed * dt) / stride * Math.PI * 2;
    const amp = this.swing;
    const s = Math.sin(this.phase);
    const targetLean = moving ? (running ? 0.2 : 0.05) : 0;
    this.lean += (targetLean - this.lean) * Math.min(1, dt * 8);
    const armDown = (moving && running) ? 1.22 : 1.32;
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
  _animateGlb(dt, running, speed) {
    if (!this.mixer) return;
    const moving = speed > 0.05;
    const want = !moving
      ? (this.actions.Idle ? 'Idle' : (this.actions.Walking ? 'Walking' : 'Running'))
      : ((running && this.actions.Running) ? 'Running' : (this.actions.Walking ? 'Walking' : 'Running'));
    const a = this.actions[want];
    if (!a) return;
    if (this.currentClip !== want) {
      const prev = this.actions[this.currentClip];
      if (prev && prev !== a) prev.fadeOut(0.18);
      a.reset().setEffectiveWeight(1).fadeIn(0.18).play();
      this.currentClip = want;
    }
    a.paused = false;
    if (want === 'Idle') a.timeScale = 1;
    else if (!moving && !this.actions.Idle) a.timeScale = 0; // hold the last step pose
    else if (want === 'Running') a.timeScale = speed / RUN_SPEED;
    else a.timeScale = speed / WALK_SPEED;
    this.mixer.update(dt);
  }
}
