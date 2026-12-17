'use strict';

/* =====================================================================
   12. SHOT + SWING EFFECTS (buffer glow, forced glyphs, tracer, swing arc)
   ===================================================================== */
const CH_BSLASH = String.fromCharCode(92);

function applySwingFx(bctx, cam, force, cols, rows) {
  if (game.batT <= 0) return;
  const p = 1 - game.batT / BAT_DUR;
  if (p < 0.28 || p > 0.74) return;
  const ta = Math.sin((p - 0.28) / 0.46 * PI);
  const cur = game.batAngleValue();
  const top = Math.min(1.25, cur + 1.08), bottom = Math.max(-2.15, cur - 0.12);
  const steps = 10;
  const outer = [], inner = [];
  for (let i = 0; i <= steps; i++) {
    const a = lerp(top, bottom, i / steps);
    outer.push(nurseLocalToWorld(game.px, game.pz, game.yaw, [0.05 + Math.sin(a) * 0.88, 0.93, 0.22 + Math.cos(a) * 0.88]));
    inner.push(nurseLocalToWorld(game.px, game.pz, game.yaw, [0.05 + Math.sin(a) * 0.80, 0.90, 0.22 + Math.cos(a) * 0.80]));
  }
  // buffer strokes make the swept air itself brighter before it becomes glyphs
  strokeWorldLine(bctx, cam, outer, '#aee5ff', 1.25, 0.72 * ta);
  strokeWorldLine(bctx, cam, inner, '#ffe1a6', 0.75, 0.52 * ta);
  // bright glyphs along the leading part of the arc
  const trailChars = ['*', '~', '-', '/', CH_BSLASH, '*', '+'];
  const from = Math.max(0, Math.floor(steps * 0.36));
  for (let i = from; i <= steps; i++) {
    const q = cam.project(outer[i]);
    if (!q) continue;
    const ch = trailChars[(i - from) % trailChars.length];
    forceCell(force, cols, rows, Math.round(q.x), Math.round(q.y), ch, i % 2 ? [208, 238, 255] : [255, 222, 160]);
  }
}

function applyShotFx(bctx, cam, force, cols, rows) {
  const fx = Math.sin(game.yaw), fz = Math.cos(game.yaw);
  if (game.gunFlash > 0 && game.gunMuzzle) {
    const f = clamp(game.gunFlash / GUN_FLASH, 0, 1);
    const m = cam.project(game.gunMuzzle);
    addGlowAt(bctx, cam, game.gunMuzzle, 0.46, [255, 222, 150], 0.95 * (0.55 + 0.45 * f));
    addGlowAt(bctx, cam, [game.gunMuzzle[0] + fx * 0.4, game.gunMuzzle[1] + 0.05, game.gunMuzzle[2] + fz * 0.4], 0.28, [255, 246, 216], 0.8 * f);
    if (m) {
      const mx = Math.round(m.x), my = Math.round(m.y);
      forceCell(force, cols, rows, mx, my, '@', [255, 249, 226]);
      const seed = game.gunSeed;
      const rayLen = f > 0.45 ? 3 : 2;
      for (let r = 0; r < 8; r++) {
        const ang = r * PI / 4 + seed;
        for (let k = 1; k <= rayLen; k++) {
          const cx = Math.round(m.x + Math.cos(ang) * k * 1.25);
          const cy = Math.round(m.y + Math.sin(ang) * k * 0.92);
          if (cx < 0 || cy < 0 || cx >= cols || cy >= rows) continue;
          if (force.has(cy * cols + cx)) continue;
          forceCell(force, cols, rows, cx, cy, k === 1 ? '#' : (k === 2 ? '*' : '+'), k === 1 ? [255, 230, 160] : (k === 2 ? [255, 204, 112] : [238, 168, 82]));
        }
      }
      // two short diagonal sparks that make the burst less symmetrical
      const sp = [[1, -2, '*'], [-2, 1, '+'], [2, 1, '*'], [-1, -2, '#']];
      for (const s of sp) {
        const cx = mx + s[0], cy = my + s[1];
        if (cx >= 0 && cy >= 0 && cx < cols && cy < rows && !force.has(cy * cols + cx)) forceCell(force, cols, rows, cx, cy, s[2], [255, 212, 125]);
      }
    }
  }
  if (game.gunTracer > 0 && game.gunMuzzle && game.gunEnd) {
    const a = cam.project(game.gunMuzzle), b = cam.project(game.gunEnd);
    if (a && b) {
      bctx.save();
      bctx.globalCompositeOperation = 'lighter';
      bctx.strokeStyle = 'rgba(255,224,150,0.88)'; bctx.lineWidth = 1.25; bctx.lineCap = 'round';
      bctx.beginPath(); bctx.moveTo(a.x + 1, a.y); bctx.lineTo(b.x, b.y); bctx.stroke();
      bctx.strokeStyle = 'rgba(255,247,222,0.52)'; bctx.lineWidth = 0.55;
      bctx.beginPath(); bctx.moveTo(a.x + 1, a.y); bctx.lineTo(b.x, b.y); bctx.stroke();
      bctx.restore();
      const x0 = Math.round(a.x), y0 = Math.round(a.y), x1 = Math.round(b.x), y1 = Math.round(b.y);
      const dx = x1 - x0, dy = y1 - y0;
      const dist = Math.max(Math.abs(dx), Math.abs(dy));
      const fade = clamp(game.gunTracer / GUN_TRACER, 0, 1);
      if (dist > 3) {
        let chLine;
        if (Math.abs(dx) < Math.abs(dy) * 0.55) chLine = '|';
        else if (Math.abs(dx) > Math.abs(dy) * 1.45) chLine = '=';
        else chLine = (dx * dy < 0) ? '/' : CH_BSLASH;
        const start = 2, end = dist - 1;
        for (let i = start; i <= end; i++) {
          const t = i / dist;
          const x = Math.round(lerp(x0, x1, t));
          const y = Math.round(lerp(y0, y1, t));
          if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
          if (force.has(y * cols + x)) continue;
          if (fade < 0.35 && (i % 2 === 0)) continue;
          const ch = i === end ? '*' : chLine;
          forceCell(force, cols, rows, x, y, ch, i % 3 === 0 ? [255, 242, 190] : [255, 207, 118]);
        }
      }
    }
  }
}

/* =====================================================================
   13. ANGLE SHELF (8 ORBIT VIEWS)
   ===================================================================== */
const ANGLE_LABELS = ['FRONT', 'FRONT-R', 'RIGHT', 'BACK-R', 'BACK', 'BACK-L', 'LEFT', 'FRONT-L'];
const ANGLE_LONG = ['front', 'front right', 'right side', 'back right', 'back', 'back left', 'left side', 'front left'];
const angleCanvases = [];
const angleViews = [];
(function buildAngleCards() {
  for (let i = 0; i < 8; i++) {
    const fig = document.createElement('figure');
    fig.className = 'angle-card' + (i === 0 ? ' front' : '') + (i === 4 ? ' back' : '');
    const cv = document.createElement('canvas');
    cv.setAttribute('aria-label', 'Nurse from the ' + ANGLE_LONG[i]);
    const cap = document.createElement('figcaption');
    const lab = document.createElement('span'); lab.textContent = ANGLE_LABELS[i];
    const deg = document.createElement('span'); deg.className = 'deg'; deg.textContent = (i * 45) + '°';
    cap.appendChild(lab); cap.appendChild(deg);
    fig.appendChild(cv); fig.appendChild(cap);
    angleGrid.appendChild(fig);
    angleCanvases.push(cv);
    angleViews.push(null);
  }
})();

function createView(canvas, opts) {
  const rect = canvas.getBoundingClientRect();
  const W = rect.width, H = rect.height;
  if (W < 8 || H < 8) return null;
  const dpr = Math.min(window.devicePixelRatio || 1, opts.maxDpr || 1.5);
  canvas.width = Math.max(1, Math.round(W * dpr));
  canvas.height = Math.max(1, Math.round(H * dpr));
  const cols = Math.max(opts.minCols || 8, Math.round(W / opts.cellDiv));
  const cw = W / cols;
  const fontPx = cw / FONT_ADV;
  const rows = Math.max(opts.minRows || 6, Math.floor(H / (fontPx * 1.035)));
  const rowH = H / rows;
  const buf = document.createElement('canvas');
  buf.width = cols; buf.height = rows;
  const bctx = buf.getContext('2d', { willReadFrequently: true });
  const charCanvas = document.createElement('canvas');
  charCanvas.width = canvas.width; charCanvas.height = canvas.height;
  const charCtx = charCanvas.getContext('2d');
  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = Math.max(1, Math.round(W)); glowCanvas.height = Math.max(1, Math.round(H));
  const glowCtx = glowCanvas.getContext('2d');
  const outCtx = canvas.getContext('2d');
  return { W, H, dpr, cols, rows, cw, rowH, fontPx, buf, bctx, charCanvas, charCtx, glowCanvas, glowCtx, outCanvas: canvas, outCtx };
}

function drawAngleView(i) {
  const view = angleViews[i];
  if (!view) return;
  const bctx = view.bctx, cols = view.cols, rows = view.rows;
  bctx.setTransform(1, 0, 0, 1, 0, 0);
  bctx.globalCompositeOperation = 'source-over'; bctx.globalAlpha = 1; bctx.filter = 'none';
  bctx.fillStyle = '#020606'; bctx.fillRect(0, 0, cols, rows);

  const az = i * PI / 4, elev = 0.16, R = 4.15;
  const target = [0, 0.96, 0];
  const camPos = [Math.sin(az) * Math.cos(elev) * R, target[1] + Math.sin(elev) * R, Math.cos(az) * Math.cos(elev) * R];
  const cam = makeCam(camPos, target, 30 * PI / 180, view.W / view.H, cols, rows);

  // quiet teal backdrop glow and a floor pool so the dark suit and curls read
  const chest = cam.project([0, 1.12, 0]);
  if (chest) addGlow(bctx, chest.x, chest.y, cols * 0.26, rows * 0.34, [38, 76, 70], 0.36);
  const foot = cam.project([0, 0.02, 0]);
  if (foot) addGlow(bctx, foot.x, foot.y, cols * 0.30, rows * 0.095, [90, 150, 150], 0.42);

  const local = buildNurseLocal({ kick: 0, batAngle: 0 });
  const tris = transformNurse(local, 0, 0, 0, NURSE_SCALE);
  drawBufferTris(bctx, cam, tris, { ambient: 0.47, key: 0.61, fill: 0.16, rim: 0.26, cameraLight: true });

  const badge = nurseLocalToWorld(0, 0, 0, NURSE_BADGE_LOCAL);
  addGlowAt(bctx, cam, badge, 0.20, [255, 246, 205], 0.95);
  const force = new Map();
  const bp = cam.project(badge);
  if (bp) {
    forceCell(force, cols, rows, Math.round(bp.x), Math.round(bp.y), '@', [255, 246, 206]);
    if (rows > 15) forceCell(force, cols, rows, Math.round(bp.x) + 1, Math.round(bp.y), '.', [255, 218, 144]);
  }
  finishView(view, bctx, force);
}

/* =====================================================================
   14. MAIN RENDER + LOOP
   ===================================================================== */
function renderGame() {
  const view = game.view;
  if (!view) return;
  const bctx = view.bctx;
  bctx.setTransform(1, 0, 0, 1, 0, 0);
  bctx.globalCompositeOperation = 'source-over'; bctx.globalAlpha = 1; bctx.filter = 'none';
  bctx.fillStyle = '#010303'; bctx.fillRect(0, 0, view.cols, view.rows);

  const cam = makeGameCam(game);
  drawGround(bctx, cam, game.pz);
  drawPools(bctx, cam, game.pz);
  fadeFarGround(bctx, view.cols, view.rows);
  drawShadows(bctx, cam, game, game.t);

  for (const h of HOUSES) {
    if (h.z1 < game.pz - 4 || h.z0 > game.pz + 23) continue;
    drawHouse(bctx, cam, h);
  }

  // props and actors are depth-sorted together
  const items = [];
  for (let i = 0; i < LAMPS.length; i++) {
    const l = LAMPS[i];
    if (l.z < game.pz - 6 || l.z > game.pz + 42) continue;
    items.push({ d: cam.depth([l.x, 1.6, l.z]), draw: () => drawLampItem(bctx, cam, i) });
  }
  for (let i = 0; i < SIGNS.length; i++) {
    const s = SIGNS[i];
    if (s.z < game.pz - 6 || s.z > game.pz + 42) continue;
    items.push({ d: cam.depth([s.x, 1.5, s.z]), draw: () => drawSignItem(bctx, cam, i) });
  }
  for (const z of game.zombies) {
    items.push({ d: cam.depth([z.x, 1.0, z.z]), draw: () => drawZombieScene(bctx, cam, z, game.t) });
  }
  items.push({ d: cam.depth([game.px, 1.0, game.pz]), draw: () => drawNurseScene(bctx, cam, game) });
  items.sort((a, b) => b.d - a.d);
  for (const it of items) it.draw();

  const force = new Map();
  applySwingFx(bctx, cam, force, view.cols, view.rows);
  applyShotFx(bctx, cam, force, view.cols, view.rows);
  finishView(view, bctx, force);
}

let lastTs = 0;
function frame(ts) {
  requestAnimationFrame(frame);
  if (!lastTs) lastTs = ts;
  let dt = (ts - lastTs) / 1000;
  lastTs = ts;
  if (!isFinite(dt) || dt < 0) dt = 0;
  dt = Math.min(dt, 0.05);
  if (!game.paused) updateGame(dt);
  renderGame();
}

/* =====================================================================
   15. INPUT: STICK, BUTTONS, KEYBOARD
   ===================================================================== */
let stickPointer = null;
function moveStick(e) {
  const r = stickEl.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let dx = e.clientX - cx, dy = e.clientY - cy;
  const max = r.width * 0.29;
  const len = Math.hypot(dx, dy);
  if (len > max) { dx *= max / len; dy *= max / len; }
  knobEl.style.transform = 'translate3d(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px,0)';
  game.stickX = dx / max;
  game.stickY = dy / max;
  if (Math.hypot(game.stickX, game.stickY) < 0.10) { game.stickX = 0; game.stickY = 0; }
}
function releaseStick() {
  stickPointer = null;
  game.stickX = 0; game.stickY = 0;
  knobEl.style.transform = 'translate3d(0,0,0)';
  stickEl.classList.remove('active');
}
stickEl.addEventListener('pointerdown', e => {
  e.preventDefault();
  unlockAudio();
  stickPointer = e.pointerId;
  try { stickEl.setPointerCapture(e.pointerId); } catch (err) {}
  stickEl.classList.add('active');
  moveStick(e);
});
stickEl.addEventListener('pointermove', e => {
  if (e.pointerId !== stickPointer) return;
  e.preventDefault();
  moveStick(e);
});
stickEl.addEventListener('pointerup', e => { if (e.pointerId === stickPointer) releaseStick(); });
stickEl.addEventListener('pointercancel', e => { if (e.pointerId === stickPointer) releaseStick(); });
stickEl.addEventListener('lostpointercapture', () => { if (stickPointer !== null) releaseStick(); });

function pulseButton(btn) {
  btn.classList.add('is-down');
  clearTimeout(btn._pulse);
  btn._pulse = setTimeout(() => btn.classList.remove('is-down'), 110);
}
function bindActionButton(btn, action) {
  btn.addEventListener('pointerdown', e => {
    e.preventDefault();
    unlockAudio();
    try { btn.setPointerCapture(e.pointerId); } catch (err) {}
    btn.classList.add('is-down');
    action();
  });
  const up = () => btn.classList.remove('is-down');
  btn.addEventListener('pointerup', up);
  btn.addEventListener('pointercancel', up);
  btn.addEventListener('lostpointercapture', up);
  btn.addEventListener('click', e => {
    if (e.detail === 0) { unlockAudio(); pulseButton(btn); action(); }
  });
  btn.addEventListener('contextmenu', e => e.preventDefault());
}
bindActionButton(btnBat, swingBat);
bindActionButton(btnGun, fireGun);

const KEYMAP = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right'
};
window.addEventListener('pointerdown', () => { unlockAudio(); }, { capture: true, passive: true });
window.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  unlockAudio();
  const k = KEYMAP[e.code];
  if (k) { game.keys[k] = true; e.preventDefault(); return; }
  if (e.code === 'KeyJ' || e.code === 'KeyB') {
    if (!e.repeat) { swingBat(); pulseButton(btnBat); }
    e.preventDefault();
  } else if (e.code === 'KeyK' || e.code === 'KeyF') {
    if (!e.repeat) { fireGun(); pulseButton(btnGun); }
    e.preventDefault();
  }
});
window.addEventListener('keyup', e => {
  const k = KEYMAP[e.code];
  if (k) game.keys[k] = false;
});
function clearInputs() {
  game.keys.up = game.keys.down = game.keys.left = game.keys.right = false;
  releaseStick();
}
window.addEventListener('blur', clearInputs);
document.addEventListener('visibilitychange', () => { if (document.hidden) clearInputs(); });

/* =====================================================================
   16. RESIZE, INIT, AND TEST HOOKS
   ===================================================================== */
function setupSceneView() {
  game.view = createView(sceneCanvas, { cellDiv: 5.65, maxDpr: 1.5, minCols: 40, minRows: 24 });
}
function setupAngleViews() {
  for (let i = 0; i < 8; i++) {
    angleViews[i] = createView(angleCanvases[i], { cellDiv: 3.0, maxDpr: 2, minCols: 18, minRows: 10 });
    drawAngleView(i);
  }
}
let resizeRaf = 0, angleRaf = 0;
function scheduleSceneResize() {
  if (resizeRaf) return;
  resizeRaf = requestAnimationFrame(() => { resizeRaf = 0; setupSceneView(); });
}
function scheduleAngles() {
  if (angleRaf) return;
  angleRaf = requestAnimationFrame(() => { angleRaf = 0; setupAngleViews(); });
}
if ('ResizeObserver' in window) {
  new ResizeObserver(scheduleSceneResize).observe(stageEl);
  new ResizeObserver(scheduleAngles).observe(angleGrid);
} else {
  window.addEventListener('resize', () => { scheduleSceneResize(); scheduleAngles(); });
}
window.addEventListener('orientationchange', () => {
  setTimeout(() => { setupSceneView(); setupAngleViews(); }, 280);
});
window.addEventListener('load', () => { setupSceneView(); setupAngleViews(); });

setupSceneView();
setupAngleViews();
updateHud();

function snapshot() {
  return {
    t: +game.t.toFixed(3), x: +game.px.toFixed(3), z: +game.pz.toFixed(3), yaw: +game.yaw.toFixed(3),
    weapon: game.weapon, hudWeapon: weaponName.textContent, hudCount: hudCount.textContent,
    alive: aliveCount(), paused: game.paused,
    stickX: +game.stickX.toFixed(3), stickY: +game.stickY.toFixed(3),
    bat: { t: +game.batT.toFixed(3), angle: +game.batAngleValue().toFixed(3), hitDone: game.batHitDone, target: game.batTarget ? game.batTarget.id : null },
    gun: { cool: +game.gunCool.toFixed(3), flash: +game.gunFlash.toFixed(3), tracer: +game.gunTracer.toFixed(3), recoil: +game.gunRecoil.toFixed(3), kick: +game.gunKickValue().toFixed(3) },
    shake: +game.shake.toFixed(4),
    zombies: game.zombies.map(z => ({ id: z.id, state: z.state, x: +z.x.toFixed(3), z: +z.z.toFixed(3), flash: +z.flash.toFixed(3), fall: +z.fall.toFixed(3), knockSpeed: z.knockSpeed, hitKind: z.hitKind })),
    audio: { gun: sfx.counts.gun, bat: sfx.counts.bat, ctx: sfx.ctx ? sfx.ctx.state : 'none' },
    view: game.view ? { cols: game.view.cols, rows: game.view.rows, W: +game.view.W.toFixed(1), H: +game.view.H.toFixed(1), dpr: game.view.dpr } : null,
    angles: angleViews.map(v => v ? { cols: v.cols, rows: v.rows, W: +v.W.toFixed(1), H: +v.H.toFixed(1) } : null),
    ramp: CHAR_TABLE.map(e => e.ch).join('')
  };
}

window.__nurseTest = {
  get state() { return snapshot(); },
  pause() { game.paused = true; },
  resume() { game.paused = false; lastTs = 0; },
  swingBat, fireGun,
  setStick(x, y) { game.stickX = clamp(x, -1, 1); game.stickY = clamp(y, -1, 1); },
  redrawAngles() { setupAngleViews(); },
  table() { return CHAR_TABLE.map(e => ({ ch: e.ch, d: +e.d.toFixed(4) })); }
};

requestAnimationFrame(frame);