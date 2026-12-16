// Studio — phone-first 3D world builder.
// One finger paints, two fingers move the camera, a button switches the mode.

import { View } from './view.js';
import { World, TOOLS, SURF, CELL, isItemTool, eraOf } from './world.js';
import { ERAS, STYLES, STYLE_LABEL, LOOKS, EXTRA_LOOKS, ART, normalizeStyleKey, unpackStyle } from './art.js';
import { Player } from './player.js';
import { BAKE_SIZE, BAKE_VERSION, bakeSources, bakeTilePixels, encodeBake } from './light.js';
import { bridgeGround, bridgeBlocked } from './bridge.js';
import {
  buildingMetrics, windowWalls, houseLayout, defaultWindows, normalizeWindows,
  windowFits, windowWorldCenter, pickWindowAt, pickBuilding, findWindowSlot, makeWindowAt,
  WIN_SIZE_STEP, WIN_SIZE_MIN, WIN_SIZE_MAX, WIN_PUSH_STEP, WIN_PUSH_MIN, WIN_PUSH_MAX,
} from './windows.js';

const $ = (id) => document.getElementById(id);
const canvas = $('c');
const view = new View(canvas);
const world = new World();
world.smallIsland();
const player = new Player(view);
const walkGroundAt = (x, z) => bridgeGround(world, x, z);
const walkBlocked = (x0, z0, x1, z1) => bridgeBlocked(world, x0, z0, x1, z1);

const state = {
  style: 'chicago',
  tool: 'grass',
  mode: 'paint',            // paint | camera
  walking: false,           // Walk mode: build tools paused, player body on the ground
  roadSurf: SURF.CEMENT,
  wallKind: 'wall',
  wallWidth: 1,             // wall strip width in wall cells (1 to 6)
  season: 1,                // season brush: 1 autumn, 2 winter, 3 spring, 0 none
  treeForm: 'round',
  size: { grass: 3, road: 3, wall: 2, tree: 2, bush: 2, lamp: 1, bench: 1, rock: 2, water: 4, season: 4, build: 2, windows: 2, style: 2, expand: 4, erase: 3 },
  era: ERAS[1].id,
  floors: 2,
  shadows: true,
  frameTimes: [],
  // mode: 'all' = every panel (the default the eye button starts with),
  // 'tools' = bottom tool row only. The Menu sets the mode; the eye follows it.
  hide: { on: false, mode: 'all' },
};

// Hand window edit for one building. Null when not editing.
let winEdit = null;   // { item, sel, arm, msg }
// Style tool state. One selected building may take its own look; styleAsk is
// open while the three choices for a whole-map change wait for a tap.
let styleSel = null;  // { item, tile }
let styleAsk = null;  // { key }
let styleMsgText = '';
let lastTool = 'grass';
const clampNum = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ---- hide the buttons ----------------------------------------------------
// The choice is kept on the device, so the app opens the way it was left.
const HUD_KEY = 'studio.hud.v2';   // v2: the default mode is now 'all'
const HUD_KEY_OLD = 'studio.hud.v1';

function applyHud() {
  document.body.classList.toggle('hide-tools', state.hide.on && state.hide.mode === 'tools');
  document.body.classList.toggle('hide-all', state.hide.on && state.hide.mode === 'all');
  const eye = $('eye');
  eye.setAttribute('aria-pressed', String(state.hide.on));
  eye.title = state.hide.on ? 'Show buttons' : 'Hide buttons';
  if (state.hide.on && state.hide.mode === 'all') $('sheet').hidden = true;
}

function saveHud() {
  try { localStorage.setItem(HUD_KEY, JSON.stringify(state.hide)); } catch (e) { /* private mode */ }
}

function setHide(on, mode) {
  if (mode === 'tools' || mode === 'all') state.hide.mode = mode;
  state.hide.on = !!on;
  applyHud();
  saveHud();
}

function loadHud() {
  try {
    // the old key held the old default mode ('tools'): drop it so a phone that
    // never picked a mode in the Menu starts with everything hidden
    localStorage.removeItem(HUD_KEY_OLD);
    const raw = localStorage.getItem(HUD_KEY);
    if (raw) {
      const d = JSON.parse(raw);
      state.hide.mode = d && d.mode === 'tools' ? 'tools' : 'all';
      state.hide.on = !!(d && d.on);
    }
  } catch (e) { /* saved value is not readable: keep the defaults */ }
  applyHud();
}

function brushRadius() { return 0.6 + state.size[state.tool] * 0.55; }

// Item size from the Size control (1 to 8).
// Trees keep their old range. Rocks go from a small stone (1) to a big boulder (8).
function itemScale(tool) {
  if (tool === 'tree') return 0.55 + (state.size.tree - 1) * 0.24;
  if (tool === 'rock') return 0.45 + (state.size.rock - 1) * 0.29;
  return 1;
}

// Gap between placed items, so big items do not grow inside each other.
function itemGap(tool) {
  if (tool === 'tree') return Math.max(1.5, itemScale('tree') * 1.1);
  if (tool === 'rock') return Math.max(1.0, itemScale('rock') * 0.8);
  return 1.0;
}

// ---- UI ------------------------------------------------------------------
function buildToolButtons() {
  const box = $('tools');
  box.innerHTML = '';
  for (const t of TOOLS) {
    const b = document.createElement('button');
    b.className = 'tool' + (t.id === state.tool ? ' on' : '');
    b.dataset.tool = t.id;
    b.innerHTML = `<span class="ico">${t.ico}</span>${t.label}`;
    b.addEventListener('click', () => setTool(t.id));
    box.appendChild(b);
  }
}

function setTool(id) {
  if (winEdit && id !== 'windows') exitWindowEdit();
  if (state.tool === 'style' && id !== 'style') {
    styleSel = null; styleAsk = null; view.styleSel = null;
  }
  if (id !== 'style') lastTool = id;
  state.tool = id;
  const sp = $('stylePanel');
  if (sp) sp.hidden = id !== 'style';
  if (id === 'style') updateStylePanel();
  for (const b of document.querySelectorAll('.tool')) b.classList.toggle('on', b.dataset.tool === id);
  $('roadRow').hidden = id !== 'road';
  $('buildRow').hidden = id !== 'build';
  $('wallRow').hidden = id !== 'wall';
  $('wallWidthRow').hidden = id !== 'wall';
  $('seasonRow').hidden = id !== 'season';
  $('treeRow').hidden = id !== 'tree';
  for (const b of document.querySelectorAll('#treeForm button')) b.classList.toggle('on', b.dataset.form === state.treeForm);
  $('size').value = state.size[id];
  $('sizeVal').textContent = state.size[id];
}

function styleLabel(key) {
  return STYLE_LABEL[normalizeStyleKey(key)] || 'Chicago';
}
function styleForItem(item) {
  const tile = world.tileAt(item.x, item.z);
  const key = tile ? tile.itemStyleKey(item) : normalizeStyleKey(world.defaultStyle || state.style);
  return ART[key] || ART.chicago;
}
function pickStyleFor(it, tile) {
  const key = normalizeStyleKey(tile ? tile.itemStyleKey(it) : state.style);
  return ART[key] || ART.chicago;
}

// Set the map default look and update the whole view; called after a style
// choice, on load, and by the test hook.
function setStyle(key) {
  key = normalizeStyleKey(key);
  state.style = key;
  world.defaultStyle = key;
  view.setStyle(key);
  // the rain overlay belongs to the neon night style only
  document.body.dataset.style = key;
  const tag = $('lookTag');
  if (tag) tag.textContent = 'Style: ' + styleLabel(key);
  updateStylePanel();
  if (winEdit) {
    // a style can change building proportions, so a picked window can fall off
    const m = winMetrics(winEdit.item);
    const walls = windowWalls(winEdit.item, m.era, m.w, m.d, m.fh, m.h);
    const list = currentWindowList();
    if (winEdit.sel >= list.length || (winEdit.sel >= 0 && !windowFits(list[winEdit.sel], walls))) {
      winEdit.sel = -1;
      view.windowSel = null;
    }
    updateWinPanel();
  }
}

// ---- hand window edit ----------------------------------------------------
function winMetrics(item) {
  const era = eraOf(item);
  const style = styleForItem(item);
  const m = buildingMetrics(era, style, item.floors || 1);
  return { era, style, ...m };
}

function currentWindowList() {
  if (!winEdit) return [];
  const m = winMetrics(winEdit.item);
  return Array.isArray(winEdit.item.win) ? winEdit.item.win : defaultWindows(winEdit.item, m.era, m.style);
}

function setWinMsg(text) {
  if (winEdit) winEdit.msg = text;
}

function updateWinPanel() {
  const panel = $('winPanel');
  if (!panel) return;
  if (!winEdit) { panel.hidden = true; return; }
  panel.hidden = false;
  const item = winEdit.item;
  const m = winMetrics(item);
  const walls = windowWalls(item, m.era, m.w, m.d, m.fh, m.h);
  const list = currentWindowList();
  const sel = winEdit.sel >= 0 && winEdit.sel < list.length ? winEdit.sel : -1;
  if (sel !== winEdit.sel) winEdit.sel = sel;
  const front = list.filter((w) => walls[w.wall] && walls[w.wall].front);
  $('winPick').textContent = sel >= 0
    ? `Picked window · ${list[sel].shape}${windowFits(list[sel], walls) ? '' : ' (outside wall)'}`
    : `All front wall windows (${front.length})`;
  const targets = sel >= 0 ? [list[sel]] : front;
  const sameShape = targets.length && targets.every((w) => w.shape === targets[0].shape) ? targets[0].shape : '';
  for (const b of document.querySelectorAll('#winPanel [data-win="shape"]')) {
    b.classList.toggle('on', b.dataset.val === sameShape);
  }
  $('winErase').classList.toggle('on', winEdit.arm === 'erase');
  $('winAdd').classList.toggle('on', winEdit.arm === 'add');
  $('winMsg').textContent = winEdit.msg || 'Tap a window to pick it, or use Add.';
}

function enterWindowEdit(item) {
  if (winEdit) {
    const old = winEdit.item;
    const ot = world.tileAt(old.x, old.z);
    if (ot) ot.dirty = true;
  }
  winEdit = { item, sel: -1, arm: null, msg: 'Tap a window to pick it, or use Add.' };
  view.windowSel = null;
  updateWinPanel();
}

function exitWindowEdit() {
  if (winEdit) {
    const t = world.tileAt(winEdit.item.x, winEdit.item.z);
    if (t) t.dirty = true;
  }
  winEdit = null;
  view.windowSel = null;
  const panel = $('winPanel');
  if (panel) panel.hidden = true;
}

// Replace the whole building item on every edit, so the tile snapshot keeps
// the old window data for Undo.
function applyWindowEdit(mutator) {
  if (!winEdit) return false;
  const item = winEdit.item;
  const tile = world.tileAt(item.x, item.z);
  const idx = tile.items.indexOf(item);
  if (idx < 0) { exitWindowEdit(); return false; }
  const m = winMetrics(item);
  const had = Array.isArray(item.win);
  const list = had ? item.win.map((w) => ({ ...w })) : defaultWindows(item, m.era, m.style);
  const prevKey = JSON.stringify(list);
  const res = mutator(list, m, item);
  if (!res) return false;
  const nextList = normalizeWindows(res.list);
  if (JSON.stringify(nextList) === prevKey) {
    if (res.sel !== undefined) winEdit.sel = res.sel;
    if (res.msg) winEdit.msg = res.msg;
    updateWinPanel();
    return false;
  }
  world.beginStroke();
  const snap = tile.snapshot();
  const nextItem = { ...item, win: nextList };
  tile.items[idx] = nextItem;
  world.mark(tile, snap);
  world.endStroke();
  winEdit.item = nextItem;
  workTouched = true;
  if (res.sel !== undefined) winEdit.sel = res.sel;
  winEdit.msg = res.msg || 'Window updated.';
  const walls = windowWalls(nextItem, m.era, m.w, m.d, m.fh, m.h);
  if (winEdit.sel >= nextList.length || (winEdit.sel >= 0 && !windowFits(nextList[winEdit.sel], walls))) {
    winEdit.sel = -1;
  }
  view.windowSel = winEdit.sel >= 0 ? { item: nextItem, index: winEdit.sel } : null;
  tile.dirty = true;
  updateWinPanel();
  return true;
}

function changeWindowProp(kind, val) {
  applyWindowEdit((list, m, item) => {
    const walls = windowWalls(item, m.era, m.w, m.d, m.fh, m.h);
    const sel = winEdit.sel >= 0 && winEdit.sel < list.length ? winEdit.sel : -1;
    const idxs = sel >= 0 ? [sel] : list.map((w, i) => i).filter((i) => walls[list[i].wall] && walls[list[i].wall].front);
    if (!idxs.length) return { list, sel, msg: 'No front wall window here. Tap Add to place one.' };
    for (const i of idxs) {
      const w = list[i];
      if (kind === 'shape') list[i] = { ...w, shape: val };
      else if (kind === 'size') list[i] = { ...w, size: clampNum(Number((w.size + val * WIN_SIZE_STEP).toFixed(2)), WIN_SIZE_MIN, WIN_SIZE_MAX) };
      else if (kind === 'push') list[i] = { ...w, push: clampNum(Number((w.push + val * WIN_PUSH_STEP).toFixed(3)), WIN_PUSH_MIN, WIN_PUSH_MAX) };
    }
    return { list, sel, msg: sel >= 0 ? 'Picked window updated.' : 'Front wall windows updated.' };
  });
}

function changeWindowCount(dir) {
  applyWindowEdit((list, m, item) => {
    const walls = windowWalls(item, m.era, m.w, m.d, m.fh, m.h);
    const lay = houseLayout(item, m.era, m.w, m.d, m.fh, m.h);
    const sel = winEdit.sel >= 0 && winEdit.sel < list.length ? winEdit.sel : -1;
    // Try the picked window's row first, then every other row already on that
    // wall, so Count More can fill a gap left on an upper floor.
    const trySlot = (wallId, base) => {
      const ys = [base.y];
      for (const w of list) {
        if (w.wall !== wallId) continue;
        if (!ys.some((v) => Math.abs(v - w.y) < 0.02)) ys.push(w.y);
      }
      for (const y of ys) {
        const slot = findWindowSlot(list, wallId, walls, m.era, lay, { ...base, wall: wallId, y });
        if (slot) return slot;
      }
      return null;
    };
    if (sel >= 0) {
      const wallId = list[sel].wall;
      const group = list.map((w, i) => i).filter((i) => list[i].wall === wallId);
      if (dir > 0) {
        const slot = trySlot(wallId, list[sel]);
        if (!slot) return { list, sel, msg: 'No room for another window on this wall.' };
        list.push(slot);
        return { list, sel: list.length - 1, msg: 'Another window added.' };
      }
      if (!group.length) return { list, sel, msg: 'No window to remove.' };
      let rm = group[group.length - 1];
      if (group.length > 1 && rm === sel) rm = group[group.length - 2];
      list.splice(rm, 1);
      let ns = sel;
      if (rm < ns) ns--; else if (rm === ns) ns = -1;
      return { list, sel: ns, msg: 'One window removed.' };
    }
    const frontIdx = list.map((w, i) => i).filter((i) => walls[list[i].wall] && walls[list[i].wall].front);
    if (dir > 0) {
      let base;
      if (frontIdx.length) {
        const ys = frontIdx.map((i) => list[i].y);
        base = { ...list[frontIdx[0]], y: ys.reduce((a, b) => a + b, 0) / ys.length, push: 0 };
      } else {
        base = { wall: 'front', u: 0.5, y: 0.55, shape: 'square', size: 1, push: 0 };
      }
      let slot = trySlot('front', { ...base, wall: 'front' });
      if (!slot && walls.bayFront) slot = trySlot('bayFront', { ...base, wall: 'bayFront' });
      if (!slot) return { list, sel: -1, msg: 'No room for another front window.' };
      list.push(slot);
      return { list, sel: -1, msg: 'Front window added.' };
    }
    if (!frontIdx.length) return { list, sel: -1, msg: 'No front wall windows to remove.' };
    const rm = frontIdx[frontIdx.length - 1];
    list.splice(rm, 1);
    return { list, sel: -1, msg: 'Front window removed.' };
  });
}

function armWindowAction(action) {
  if (!winEdit) return;
  winEdit.arm = winEdit.arm === action ? null : action;
  winEdit.msg = winEdit.arm === 'erase' ? 'Erase: tap a window to remove it.'
    : winEdit.arm === 'add' ? 'Add: tap the wall where the window should go.'
    : 'Tap a window to pick it, or use Add.';
  updateWinPanel();
}

function addWindowAtHit(hit) {
  if (!winEdit) return;
  applyWindowEdit((list, m, item) => {
    const walls = windowWalls(item, m.era, m.w, m.d, m.fh, m.h);
    const win = makeWindowAt(hit.wallId, hit.u, hit.y, list, walls);
    if (!win) return { list, sel: winEdit.sel, msg: 'Does not fit on the wall there.' };
    list.push(win);
    return { list, sel: list.length - 1, msg: 'Window added where you tapped.', arm: null };
  });
  winEdit.arm = null;
  updateWinPanel();
}

function eraseWindowAtHit(hit) {
  if (!winEdit) return;
  if (!hit || hit.index < 0) {
    winEdit.msg = 'Tap a window to remove it.';
    updateWinPanel();
    return;
  }
  const idx = hit.index;
  applyWindowEdit((list, m, item) => {
    if (idx >= list.length) return null;
    list.splice(idx, 1);
    let ns = winEdit.sel;
    if (idx < ns) ns--; else if (idx === ns) ns = -1;
    return { list, sel: ns, msg: 'Window removed.', arm: null };
  });
  winEdit.arm = null;
  updateWinPanel();
}

function onWindowTap(ray) {
  if (!winEdit) {
    const b = pickBuilding(ray, world, pickStyleFor);
    if (b) {
      enterWindowEdit(b.item);
    } else {
      $('winMsg').textContent = 'Tap a building to edit its windows.';
    }
    return;
  }
  const item = winEdit.item;
  const m = winMetrics(item);
  const walls = windowWalls(item, m.era, m.w, m.d, m.fh, m.h);
  const list = currentWindowList();
  const hit = pickWindowAt(item, m.era, m.style, ray, walls, list);
  const armed = winEdit.arm;
  if (armed === 'add') {
    if (!hit) { winEdit.msg = 'Tap the wall to place a window.'; updateWinPanel(); return; }
    addWindowAtHit(hit);
    return;
  }
  if (armed === 'erase') {
    eraseWindowAtHit(hit);
    return;
  }
  const b = pickBuilding(ray, world, pickStyleFor);
  if (b && b.item !== item && (!hit || b.t < hit.t)) { enterWindowEdit(b.item); return; }
  if (hit && hit.index >= 0) {
    winEdit.sel = hit.index;
    winEdit.msg = 'Window picked. The buttons change this one.';
  } else {
    winEdit.sel = -1;
    winEdit.msg = hit ? 'No window there. The buttons change the front wall.' : 'Tap a building to edit its windows.';
  }
  const hasWin = Array.isArray(item.win);
  view.windowSel = hasWin && winEdit.sel >= 0 ? { item, index: winEdit.sel } : null;
  if (hasWin) {
    const t = world.tileAt(item.x, item.z);
    if (t) t.dirty = true;
  }
  updateWinPanel();
}

function onWinButton(act, val) {
  if (act === 'done') { exitWindowEdit(); return; }
  if (!winEdit) return;
  if (act === 'shape') changeWindowProp('shape', val);
  else if (act === 'count') changeWindowCount(Number(val));
  else if (act === 'size') changeWindowProp('size', Number(val));
  else if (act === 'push') changeWindowProp('push', Number(val));
  else if (act === 'erase' || act === 'add') armWindowAction(act);
}

// ---- Style tool ----------------------------------------------------------
function setStyleMsg(text) {
  styleMsgText = text;
  const el = $('styleMsg');
  if (el) el.textContent = text;
}

function styleSelEntry() {
  if (!styleSel || !styleSel.item) return null;
  const tile = world.tileAt(styleSel.item.x, styleSel.item.z);
  if (!tile || tile.items.indexOf(styleSel.item) < 0) {
    styleSel = null;
    view.styleSel = null;
    return null;
  }
  return { item: styleSel.item, tile };
}

function styleSelName(sel) {
  const era = eraOf(sel.item);
  return era.label || String(era.id || sel.item.kind || 'piece').replace('chi_', '').replace(/_/g, ' ');
}

function updateStylePanel() {
  const panel = $('stylePanel');
  if (!panel) return;
  if (state.tool !== 'style') { panel.hidden = true; return; }
  panel.hidden = false;
  const sel = styleSelEntry();
  const def = normalizeStyleKey(world.defaultStyle || state.style);
  const active = sel ? sel.tile.itemStyleKey(sel.item) : def;
  const info = $('styleInfo');
  if (info) {
    info.textContent = sel
      ? `Selected: ${styleSelName(sel)} · ${styleLabel(active)}`
      : `Default for new pieces: ${styleLabel(def)}`;
  }
  for (const b of document.querySelectorAll('#stylePanel [data-look]')) {
    b.classList.toggle('on', b.dataset.look === active);
  }
  const ask = $('styleAsk');
  if (ask) {
    ask.hidden = !styleAsk;
    if (styleAsk) {
      $('styleAskText').textContent = `Apply ${styleLabel(styleAsk.key)} to the map?`;
      const hint = $('styleSelHint');
      if (hint) hint.hidden = !!sel;
    }
  }
  const msg = $('styleMsg');
  if (msg) msg.textContent = styleAsk ? `Choose how to apply ${styleLabel(styleAsk.key)}.` : (styleMsgText || 'Tap a building to select it, or pick a style for the whole map.');
}

function chooseLook(key) {
  key = normalizeStyleKey(key);
  const sel = styleSelEntry();
  const def = normalizeStyleKey(world.defaultStyle || state.style);
  const selKey = sel ? sel.tile.itemStyleKey(sel.item) : null;
  if (!hasWork() && !sel) {
    applyStyleAction('all', key);
    return;
  }
  if (key === def && (!sel || selKey === key)) {
    styleAsk = null;
    setStyleMsg(`${styleLabel(key)} is already in use here.`);
    updateStylePanel();
    return;
  }
  styleAsk = { key };
  updateStylePanel();
}

function applyStyleAction(act, key) {
  if (act === 'cancel') { styleAsk = null; updateStylePanel(); return; }
  if (!key && styleAsk) key = styleAsk.key;
  key = normalizeStyleKey(key);
  styleAsk = null;
  if (act === 'selected') {
    const sel = styleSelEntry();
    if (!sel) {
      setStyleMsg('Tap a building to select it first, then choose Restyle selected.');
      updateStylePanel();
      return;
    }
    const next = world.setItemStyle(sel.item, key);
    if (next) {
      styleSel = { item: next, tile: sel.tile };
      view.styleSel = { item: next, tile: sel.tile };
      view.dirty = true;
      workTouched = true;
      setStyleMsg(`Selected piece restyled: ${styleLabel(key)}.`);
    }
    updateStylePanel();
    return;
  }
  if (act === 'new') {
    world.keepOldAndSetDefault(key);
    setStyle(key);
    workTouched = true;
    setStyleMsg(`New pieces will use ${styleLabel(key)}. Old pieces keep their style.`);
    updateStylePanel();
    return;
  }
  // Convert all: every tile and every piece takes the chosen look.
  world.convertAllStyle(key);
  setStyle(key);
  workTouched = true;
  if (!styleSelEntry()) view.styleSel = null;
  setStyleMsg(`Whole map restyled: ${styleLabel(key)}.`);
  updateStylePanel();
}

function onStyleTap(ray) {
  if (!ray) return;
  const hit = pickBuilding(ray, world, pickStyleFor);
  styleAsk = null;
  if (hit) {
    styleSel = { item: hit.item, tile: hit.tile };
    view.styleSel = { item: hit.item, tile: hit.tile };
    setStyleMsg('Selected. Pick a style, then choose Restyle selected.');
  } else {
    styleSel = null;
    view.styleSel = null;
    setStyleMsg('Tap a building to select it, or pick a style for the whole map.');
  }
  updateStylePanel();
}

function setMode(m) {
  state.mode = m;
  const btn = $('mode');
  btn.textContent = m === 'paint' ? 'Paint' : 'Camera';
  btn.classList.toggle('cam', m === 'camera');
}

function toast(text) {
  const el = $('msg');
  el.textContent = text;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { el.textContent = ''; }, 2600);
}

function buildEraSelect() {
  const sel = $('era');
  sel.innerHTML = '';
  for (const e of ERAS) {
    const o = document.createElement('option');
    o.value = e.id;
    o.textContent = e.label;
    sel.appendChild(o);
  }
  sel.value = state.era;
}

// ---- input ---------------------------------------------------------------
const pointers = new Map();
let stroke = null;
let gesture = null;
let mouseOrbit = null;
let lookDrag = null;

function ndc(ev) {
  const r = canvas.getBoundingClientRect();
  return [((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1];
}

function fingerAngle() {
  const pts = [...pointers.values()];
  return Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
}

function beginGesture() {
  const pts = [...pointers.values()];
  const cx = (pts[0].x + pts[1].x) / 2;
  const cy = (pts[0].y + pts[1].y) / 2;
  // A second finger that lands right after the first means the player wants
  // to move the camera, not paint. Drop the mark the first finger made.
  if (stroke && stroke.pushed && performance.now() - stroke.t0 < 260) {
    world.endStroke();
    world.undo();
    world.redoStack.length = 0;
    view.syncCells(world);
    view.grassDirty = true;
    view.dirty = true;
  }
  gesture = { cx, cy, dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1, angle: fingerAngle(), two: true };
  stroke = null;
}

function endStroke() {
  world.endStroke();
  stroke = null;
}

// One undo step per stroke, and remember that this stroke made one.
function pushOnce(force) {
  if (force || !stroke || !stroke.pushed) {
    world.beginStroke();
    workTouched = true;
    if (stroke) stroke.pushed = true;
  }
}

function applyPaint(x, z, first) {
  const tool = state.tool;
  const r = brushRadius();
  if (tool === 'grass') {
    if (first) pushOnce();
    world.paintDisc(x, z, r, SURF.GRASS, false);
    // wildflowers come with the grass
    for (let i = 0; i < 3; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.random() * r;
      world.paintDisc(x + Math.cos(a) * d, z + Math.sin(a) * d, 0.3, SURF.FLOWER, false);
    }
    view.syncCells(world);
    view.grassDirty = true;
  } else if (tool === 'road') {
    if (first) pushOnce();
    // a solid item or a wall in the way keeps the road out of its cell
    if (takenAt(x, z)) { refuse(x, z); return; }
    const changed = world.paintDisc(x, z, r, state.roadSurf, false, true);
    if (!changed && first) refuse(x, z);
    view.syncCells(world);
    view.grassDirty = true;
  } else if (tool === 'water') {
    if (first) pushOnce();
    world.paintDisc(x, z, r, SURF.WATER, false);
    view.syncCells(world);
    view.grassDirty = true;
  } else if (tool === 'season') {
    if (first) pushOnce();
    world.paintSeason(x, z, r, state.season);
    view.syncCells(world);
    view.grassDirty = true;
    view.dirty = true;
  } else if (tool === 'expand') {
    if (first) pushOnce();
    world.paintDisc(x, z, r, SURF.GRASS, true);
    view.syncCells(world);
    view.grassDirty = true;
  } else if (tool === 'erase') {
    if (first) pushOnce();
    world.eraseDisc(x, z, r);
    view.syncCells(world);
    view.grassDirty = true;
    view.dirty = true;
  } else if (tool === 'wall') {
    if (first) pushOnce();
    const prev = stroke && stroke.lastX !== undefined ? [stroke.lastX, stroke.lastZ] : [x, z];
    const changed = world.wallLine(prev[0], prev[1], x, z, state.wallKind, state.wallWidth);
    if (!changed) refuse(x, z);
    view.dirty = true;
  } else if (isItemTool(tool)) {
    placeItem(x, z, first);
  }
}

// ---- taken spots ---------------------------------------------------------
// A cell is 0.25 units wide. A spot is taken when its cell holds a solid item
// (bench, lamp, rock, tree, bush or building), or a wall or fence. A building
// takes every cell inside its walls. The Road and Wall tools also count a cell
// that already has that same paint as taken: there is nothing new to draw.
const TAKEN_TEXT = 'Taken — there is something here.';
let takenLast = { t: -1e9, x: 0, z: 0 };
let hintTimer = 0;

function takenAt(x, z, opts = {}) {
  const [cx, cz] = world.tileAt(x, z).toCell(x, z);
  if (world.wallsAt(x, z)) return true;
  for (const it of world.items) {
    if (it.kind === 'build') {
      if (Math.hypot(it.x - x, it.z - z) < 1.6) return true;
      continue;
    }
    // A building may be placed over a tree: the tree is moved out afterwards.
    if (opts.ignoreTrees && it.kind === 'tree') continue;
    const t = world.tileAt(it.x, it.z);
    const [ix, iz] = t.toCell(it.x, it.z);
    if (t === world.tileAt(x, z) && ix === cx && iz === cz) return true;
  }
  return false;
}

// Tell the player, softly: a short message and a ring on the spot. No sound,
// no shake, nothing to dismiss. The ring fades by itself in about a second.
function refuse(x, z) {
  const now = performance.now();
  if (now - takenLast.t < 500 && Math.hypot(x - takenLast.x, z - takenLast.z) < 1.2) return;
  takenLast = { t: now, x, z };
  const el = $('hint');
  if (el) {
    el.textContent = TAKEN_TEXT;
    el.classList.add('on');
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => el.classList.remove('on'), 1500);
  }
  view.showTaken(x, z);
}

function placeItem(x, z, first) {
  if (state.tool === 'build') {
    for (const it of world.items) {
      if (it.kind === 'build' && Math.hypot(it.x - x, it.z - z) < 3.4) { refuse(x, z); return; }
    }
    if (takenAt(x, z, { ignoreTrees: true })) { refuse(x, z); return; }
    if (first) pushOnce();
    const building = world.addItem('build', x, z, { floors: state.floors, era: state.era, style: state.style });
    world.relocateTreesNear(building);
    view.dirty = true;
    return;
  }
  const spacing = itemGap(state.tool);
  for (const it of world.items) {
    if (it.kind === state.tool && Math.hypot(it.x - x, it.z - z) < spacing) { refuse(x, z); return; }
  }
  const scale = itemScale(state.tool);
  const form = state.tool === 'tree' ? state.treeForm : '';
  // A tree needs its whole crown clear of houses, fences, cars, lamps and
  // other trees, not just the one cell under its trunk.
  if (state.tool === 'tree' && !world.treeFits(x, z, form, scale)) { refuse(x, z); return; }
  if (takenAt(x, z)) { refuse(x, z); return; }
  if (first) pushOnce();
  world.addItem(state.tool, x, z, { rot: Math.random() * Math.PI * 2, scale, form, style: state.style });
  view.dirty = true;
}

function onDown(ev) {
  // Right mouse drag spins the world, like two fingers on a phone.
  if (ev.pointerType === 'mouse' && ev.button === 2) {
    canvas.setPointerCapture?.(ev.pointerId);
    mouseOrbit = { x: ev.clientX, y: ev.clientY, walk: state.walking };
    return;
  }
  if (ev.pointerType === 'mouse' && ev.button !== 0) return;
  canvas.setPointerCapture?.(ev.pointerId);
  pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  if (state.walking) {
    // Walk mode: a finger drag turns the camera; it never places objects.
    if (pointers.size === 1) lookDrag = { id: ev.pointerId, x: ev.clientX, y: ev.clientY };
    return;
  }
  if (pointers.size === 2) { beginGesture(); return; }
  if (pointers.size > 2) return;

  const [nx, ny] = ndc(ev);
  if (state.mode === 'camera') {
    gesture = { x: ev.clientX, y: ev.clientY, two: false };
    return;
  }
  if (state.tool === 'windows') {
    const ray = view.ray(nx, ny);
    if (ray) onWindowTap(ray);
    return;
  }
  if (state.tool === 'style') {
    const ray = view.ray(nx, ny);
    if (ray) onStyleTap(ray);
    return;
  }
  const p = view.groundPoint(nx, ny);
  if (!p) return;
  if (isItemTool(state.tool)) {
    placeItem(p[0], p[1], true);
    stroke = { lastX: p[0], lastZ: p[1], item: true, startX: p[0], startZ: p[1], t0: performance.now() };
    return;
  }
  stroke = { lastX: p[0], lastZ: p[1], startX: p[0], startZ: p[1], t0: performance.now() };
  // keep the timestamp through the interpolation helper
  applyPaint(p[0], p[1], true);
}

function onMove(ev) {
  if (mouseOrbit) {
    const dx = ev.clientX - mouseOrbit.x, dy = ev.clientY - mouseOrbit.y;
    if (mouseOrbit.walk) view.walkLook(dx, dy);
    else view.orbit(dx, dy);
    mouseOrbit = { x: ev.clientX, y: ev.clientY, walk: mouseOrbit.walk };
    return;
  }
  const prev = pointers.get(ev.pointerId);
  if (!prev) return;
  const dx = ev.clientX - prev.x;
  const dy = ev.clientY - prev.y;
  prev.x = ev.clientX; prev.y = ev.clientY;
  pointers.set(ev.pointerId, prev);

  if (state.walking) {
    if (lookDrag && ev.pointerId === lookDrag.id) view.walkLook(dx, dy);
    return;
  }

  if (pointers.size >= 2) {
    if (!gesture) beginGesture();
    const pts = [...pointers.values()];
    const cx = (pts[0].x + pts[1].x) / 2;
    const cy = (pts[0].y + pts[1].y) / 2;
    const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
    const angle = fingerAngle();
    if (gesture && gesture.two) {
      // Turn the two fingers: the world spins with them. Pan and pinch still work.
      let turn = angle - gesture.angle;
      if (turn > Math.PI) turn -= Math.PI * 2;
      if (turn < -Math.PI) turn += Math.PI * 2;
      view.twist(turn);
      view.pan(cx - gesture.cx, cy - gesture.cy);
      view.zoom((gesture.dist - dist) * 0.0035);
    }
    gesture = { cx, cy, dist, angle, two: true };
    return;
  }
  if (state.mode === 'camera') {
    view.orbit(dx, dy);
    return;
  }
  if (!stroke) return;
  const [nx, ny] = ndc(ev);
  const p = view.groundPoint(nx, ny);
  if (!p) return;
  if (stroke.item) {
    const d = Math.hypot(p[0] - stroke.lastX, p[1] - stroke.lastZ);
    const gap = state.tool === 'build' ? 3.6 : state.tool === 'rock' ? Math.max(1.6, itemScale('rock') * 0.9) : 1.6;
    if (d < gap) return;
    placeItem(p[0], p[1], true);
    stroke.lastX = p[0]; stroke.lastZ = p[1];
    return;
  }
  if (state.tool === 'wall') {
    const changed = world.wallLine(stroke.lastX, stroke.lastZ, p[0], p[1], state.wallKind, state.wallWidth);
    if (!changed) refuse(p[0], p[1]);
    view.dirty = true;
  } else if (state.tool === 'erase') {
    const steps = Math.max(1, Math.ceil(Math.hypot(p[0] - stroke.lastX, p[1] - stroke.lastZ) / CELL));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      world.eraseDisc(stroke.lastX + (p[0] - stroke.lastX) * t, stroke.lastZ + (p[1] - stroke.lastZ) * t, brushRadius());
    }
    view.syncCells(world);
    view.grassDirty = true;
    view.dirty = true;
  } else if (isItemTool(state.tool)) {
    placeItem(p[0], p[1], true);
  } else {
    // interpolate so fast finger drags leave no gaps
    const steps = Math.max(1, Math.ceil(Math.hypot(p[0] - stroke.lastX, p[1] - stroke.lastZ) / (CELL * 1.2)));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      applyPaint(stroke.lastX + (p[0] - stroke.lastX) * t, stroke.lastZ + (p[1] - stroke.lastZ) * t, false);
    }
  }
  stroke.lastX = p[0];
  stroke.lastZ = p[1];
}

function onUp(ev) {
  if (ev.button === 2) mouseOrbit = null;
  if (lookDrag && ev.pointerId === lookDrag.id) lookDrag = null;
  pointers.delete(ev.pointerId);
  if (pointers.size < 2) gesture = null;
  if (pointers.size === 0) endStroke();
}

canvas.addEventListener('pointerdown', onDown);
canvas.addEventListener('pointermove', onMove);
canvas.addEventListener('pointerup', onUp);
canvas.addEventListener('pointercancel', onUp);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// ---- Walk mode -----------------------------------------------------------
// One button switches between building and walking. Switching only moves the
// camera and the body; the map and the save data are never touched.
let savedCam = null;
const WALK_KEYS = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r' };
const keys = new Set();
const stickVec = { x: 0, y: 0 };    // left move stick, length 0..1 (how far it is pushed)
const camVec = { x: 0, y: 0 };      // right camera stick, length 0..1 (y > 0 = up = look up)
let runLocked = false;              // left stick run lock: keeps running after the thumb lifts
const lockDir = { x: 0, y: 1 };     // stick direction kept while the run is locked
let stickId = null, camId = null;

function setRunLock(on) {
  on = !!on && state.walking;
  if (on === runLocked) return;
  runLocked = on;
  $('stick').classList.toggle('locked', on);
  $('runLock').hidden = !on;
}

function resetWalkControls() {
  keys.clear();
  setRunLock(false);
  lockDir.x = 0; lockDir.y = 1;
  stickVec.x = 0; stickVec.y = 0;
  camVec.x = 0; camVec.y = 0;
  stickId = null; camId = null;
  $('stickKnob').style.transform = 'translate(0px, 0px)';
  $('camKnob').style.transform = 'translate(0px, 0px)';
}

function setWalk(on) {
  on = !!on;
  if (on === state.walking) return;
  if (on && baking) bakeCancel = true;   // walking cancels a bake in progress
  if (on && winEdit) exitWindowEdit();
  if (on) { styleSel = null; styleAsk = null; view.styleSel = null; updateStylePanel(); }
  endStroke();
  pointers.clear();
  gesture = null;
  mouseOrbit = null;
  lookDrag = null;
  state.walking = on;
  resetWalkControls();
  document.body.classList.toggle('walking', on);
  $('walk').setAttribute('aria-pressed', String(on));
  $('walkUi').hidden = !on;
  $('hint').classList.remove('on');
  if (on) {
    savedCam = { x: view.target.x, z: view.target.z, theta: view.theta, phi: view.phi, dist: view.dist };
    const px = savedCam.x, pz = savedCam.z;
    const dir = view.theta + Math.PI; // the way the build camera looks
    player.place(px, pz, dir, bridgeGround(world, px, pz));
    view.walkCam.yaw = dir;
    view.walkCam.el = 0.26;
    view.follow = player;
    view.target.set(px, 0, pz);
  } else {
    view.follow = null;
    player.hide();
    if (savedCam) {
      view.target.set(savedCam.x, 0, savedCam.z);
      view.theta = savedCam.theta;
      view.phi = savedCam.phi;
      view.dist = savedCam.dist;
      savedCam = null;
    }
    view.clampTarget();
  }
  view.grassDirty = true;
  view.farDirty = true;
}

window.addEventListener('keydown', (e) => {
  const tag = e.target && e.target.tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') { if (state.walking) keys.add('run'); return; }
  if (!state.walking) return;
  const k = WALK_KEYS[e.code];
  if (k) { keys.add(k); e.preventDefault(); }
});
window.addEventListener('keyup', (e) => {
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') keys.delete('run');
  const k = WALK_KEYS[e.code];
  if (k) keys.delete(k);
});
window.addEventListener('blur', () => keys.clear());

// Left thumb stick: move in the way the camera looks.
//   half push = walk, further out = run faster, smoothly
//   push up to the lock spot at the top of the ring = run locks on
//   pull the knob back toward the centre = the lock lets go
const stickEl = $('stick'), knobEl = $('stickKnob');
const STICK = { max: 0.34, lockUp: 0.40, lockSide: 0.24, lockR: 0.43, release: 0.55 };
function readStick(ev) {
  const r = stickEl.getBoundingClientRect();
  const w = r.width;
  let dx = ev.clientX - (r.left + w / 2);
  let dy = ev.clientY - (r.top + r.height / 2);
  const max = w * STICK.max, lockR = w * STICK.lockR;
  const len = Math.hypot(dx, dy) || 0.0001;
  if (runLocked) {
    if (len < max * STICK.release) {
      // pulled back toward the centre: release the lock and go back to analog speed
      setRunLock(false);
    } else {
      // keep steering at run speed
      stickVec.x = dx / len; stickVec.y = -dy / len;
      lockDir.x = stickVec.x; lockDir.y = stickVec.y;
      const k = Math.min(lockR, len) / len;
      knobEl.style.transform = `translate(${(dx * k).toFixed(1)}px, ${(dy * k).toFixed(1)}px)`;
      return;
    }
  }
  // lock spot: a little further up than the normal full push, at the top of the ring
  if (dy <= -w * STICK.lockUp && Math.abs(dx) <= w * STICK.lockSide) {
    setRunLock(true);
    stickVec.x = dx / len; stickVec.y = -dy / len;
    lockDir.x = stickVec.x; lockDir.y = stickVec.y;
    knobEl.style.transform = `translate(0px, ${(-lockR).toFixed(1)}px)`;
    return;
  }
  if (len > max) { dx = dx / len * max; dy = dy / len * max; }
  stickVec.x = dx / max; stickVec.y = -dy / max;
  knobEl.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
}
stickEl.addEventListener('pointerdown', (e) => {
  if (!state.walking) return;
  e.preventDefault();
  stickId = e.pointerId;
  stickEl.setPointerCapture?.(e.pointerId);
  readStick(e);
});
stickEl.addEventListener('pointermove', (e) => { if (e.pointerId !== stickId) return; readStick(e); });
const stickUp = (e) => {
  if (e.pointerId !== stickId) return;
  stickId = null;
  if (runLocked) {
    // locked: keep running the way the stick was pushed, knob shows the lock spot
    stickVec.x = lockDir.x; stickVec.y = lockDir.y;
    knobEl.style.transform = `translate(0px, ${(-stickEl.getBoundingClientRect().width * STICK.lockR).toFixed(1)}px)`;
  } else {
    stickVec.x = 0; stickVec.y = 0;
    knobEl.style.transform = 'translate(0px, 0px)';
  }
};
stickEl.addEventListener('pointerup', stickUp);
stickEl.addEventListener('pointercancel', stickUp);

// Right thumb stick: left/right turns the view, up/down looks up/down.
const camEl = $('camStick'), camKnob = $('camKnob');
function readCam(ev) {
  const r = camEl.getBoundingClientRect();
  const w = r.width;
  let dx = ev.clientX - (r.left + w / 2);
  let dy = ev.clientY - (r.top + r.height / 2);
  const max = w * 0.34;
  const len = Math.hypot(dx, dy);
  if (len > max) { dx = dx / len * max; dy = dy / len * max; }
  camVec.x = dx / max; camVec.y = -dy / max;
  camKnob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
}
camEl.addEventListener('pointerdown', (e) => {
  if (!state.walking) return;
  e.preventDefault();
  camId = e.pointerId;
  camEl.setPointerCapture?.(e.pointerId);
  readCam(e);
});
camEl.addEventListener('pointermove', (e) => { if (e.pointerId !== camId) return; readCam(e); });
const camUp = (e) => {
  if (e.pointerId !== camId) return;
  camId = null;
  camVec.x = 0; camVec.y = 0;
  camKnob.style.transform = 'translate(0px, 0px)';
};
camEl.addEventListener('pointerup', camUp);
camEl.addEventListener('pointercancel', camUp);

// ---- world actions -------------------------------------------------------
function afterWorldChange() {
  if (winEdit) exitWindowEdit();
  styleSel = null; styleAsk = null; view.styleSel = null;
  view.syncCells(world);
  view.dirty = true;
  view.grassDirty = true;
  view.refreshBakes(world);
}

function download(name, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function savedKey() { return 'studio.world.v1'; }

// A map has work in it once the player has painted, placed something, loaded a
// map or loaded a saved world. The untouched starting island does not count, so
// the first tap on Beverly loads without a question.
let workTouched = false;
function hasWork() { return workTouched; }

function hideBeverlyAsk() {
  const el = $('beverlyAsk');
  if (el) el.hidden = true;
}

// Beverly: the first area of Greywater, saved as studio/maps/beverly.json in
// the same save format the Export JSON button writes.
async function loadBeverly() {
  if (winEdit) exitWindowEdit();
  try {
    const res = await fetch('./maps/beverly.json');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    world.loadJSON(data);
    applyMapBake(data);
    workTouched = true;
    setStyle('chicago');
    afterWorldChange();
    // open at the south end of the main street, looking north
    view.target.set(32, 0, 78);
    view.theta = 0;
    view.phi = 0.9;
    view.dist = 17;
    view.clampTarget();
    view.grassDirty = true;
    view.farDirty = true;
    hideBeverlyAsk();
    $('sheet').hidden = true;
    toast('Beverly loaded');
  } catch (e) {
    hideBeverlyAsk();
    toast('Could not load Beverly');
  }
}

// ---- baked light ---------------------------------------------------------
// "Bake light" works out the shadows, eaves shade and warm lamp/porch pools
// once, one tile at a time, into one small compressed picture per tile. The
// pictures are saved with the map; after that the ground shader only reads a
// texture, with no real lights and no extra drawing pass. If the bake is
// stopped or the tab closes before the last tile, nothing is changed yet: the
// old bake (or none) stays and the map loads fine.
let baking = false;
let bakeCancel = false;
let bakeSignTimer = 0;
let bakeInfo = null;

function showBakeSign(text, canStop, hideAfter) {
  const el = $('bakeSign');
  if (!el) return;
  clearTimeout(bakeSignTimer);
  $('bakeText').textContent = text;
  $('bakeStop').hidden = !canStop;
  el.hidden = false;
  if (hideAfter) bakeSignTimer = setTimeout(() => { el.hidden = true; }, hideAfter);
}

const yieldTurn = () => new Promise((res) => {
  let done = false;
  const go = () => { if (!done) { done = true; res(); } };
  requestAnimationFrame(go);
  setTimeout(go, 60);
});

function bakeTileList() {
  const tiles = [];
  for (const key of view.tileViews.keys()) {
    const t = world.tiles.get(key);
    if (t) tiles.push(t);
  }
  // nearest tile first, so the one under the camera is ready soonest
  const cx = view.target.x, cz = view.target.z;
  tiles.sort((a, b) => Math.hypot(a.ox - cx, a.oz - cz) - Math.hypot(b.ox - cx, b.oz - cz));
  return tiles;
}

function bakePayload() {
  const tiles = {};
  let n = 0;
  for (const t of world.tiles.values()) {
    if (t.bake) { tiles[t.key] = t.bake; n++; }
  }
  if (!n) return null;
  return { v: BAKE_VERSION, size: BAKE_SIZE, tiles };
}

function writeSave() {
  const payload = { w: world.toJSON(), style: normalizeStyleKey(world.defaultStyle || state.style) };
  const bk = bakePayload();
  if (bk) payload.bake = bk;
  localStorage.setItem(savedKey(), JSON.stringify(payload));
  return payload;
}

// Saving bakes the light first when the Realistic style is in use, then writes
// the map and the baked numbers together. Other styles save as they did before.
async function saveNow() {
  if (normalizeStyleKey(world.defaultStyle || state.style) === 'realistic') {
    await runBake({ save: false });
  }
  return writeSave();
}

function applyMapBake(data) {
  const bk = data && data.bake;
  if (!bk || bk.v !== BAKE_VERSION || bk.size !== BAKE_SIZE || !bk.tiles) return 0;
  let n = 0;
  for (const [key, url] of Object.entries(bk.tiles)) {
    const t = world.tiles.get(key);
    if (t && typeof url === 'string' && url.indexOf('data:image/') === 0) {
      t.bake = url;
      t.bakeDecoded = undefined;
      n++;
    }
  }
  return n;
}

// An edit changes the shadows and pools around the edited tile, so the light
// baked on that tile and its eight neighbours is dropped until the next bake.
function dropBakeNear(tx, tz) {
  let changed = false;
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const t = world.tiles.get(world.key(tx + dx, tz + dz));
    if (!t) continue;
    if (t.bake || t.bakeDecoded || t.vlight || t.glight) {
      delete t.bake;
      delete t.bakeDecoded;
      delete t.vlight;
      t.vlightN = 0;
      delete t.glight;
      t.dirty = true;
      changed = true;
    }
  }
  if (changed) { view.dirty = true; view.refreshBakes(world); }
  return changed;
}

async function runBake(opts = {}) {
  const doSave = opts.save !== false;
  if (baking) return null;
  const tiles = bakeTileList();
  if (!tiles.length) { if (!opts.quiet) showBakeSign('No tiles to bake', false, 2200); return null; }
  baking = true;
  bakeCancel = false;
  bakeInfo = null;
  $('sheet').hidden = true;
  hideBeverlyAsk();
  const t0 = performance.now();
  const all = [...world.tiles.values()];
  const perTileMs = [];
  const old = new Map();
  let bytes = 0, solidBytes = 0, groundBytes = 0, verts = 0, groundVerts = 0, baked = 0;
  try {
    showBakeSign(`Baking light… ${tiles.length} tiles`, false);
    await yieldTurn();                      // let the sign show before the work
    if (bakeCancel) { showBakeSign('Bake stopped — map not changed', false, 2600); return null; }
    // One synchronous pass over the loaded tiles. Realistic tiles get per-corner
    // solid and ground light; other styles keep the old PNG ground bake.
    const work0 = performance.now();
    for (const tile of tiles) {
      const tv = view.tileViews.get(tile.key);
      if (!tv) continue;
      old.set(tile.key, {
        bake: tile.bake, bakeDecoded: tile.bakeDecoded,
        vlight: tile.vlight, vlightN: tile.vlightN, glight: tile.glight,
      });
      const t1 = performance.now();
      if (view.tileStyleKey(tile) === 'realistic') {
        const r = view.bakeTileLight(tile, tv, all);
        solidBytes += r.solidBytes;
        groundBytes += r.groundBytes;
        bytes += r.solidBytes + r.groundBytes;
        verts += r.verts;
        groundVerts += r.groundVerts;
        baked++;
        perTileMs.push(r.ms);
      } else {
        const src = bakeSources(world, tile, all);
        const px = bakeTilePixels(tile, src);
        const url = encodeBake(px);
        tile.bake = url;
        tile.bakeDecoded = px;
        bytes += url.length;
        perTileMs.push(performance.now() - t1);
      }
    }
    const workMs = Math.round(performance.now() - work0);
    view.refreshBakes(world);
    let saved = true;
    if (doSave) { try { writeSave(); } catch (e) { saved = false; } }
    const ms = Math.round(performance.now() - t0);
    bakeInfo = {
      ms, tiles: perTileMs.length, bytes, perTileMs: perTileMs.map((v) => Math.round(v)),
      saved, solidBytes, groundBytes, verts, groundVerts, workMs, baked,
    };
    showBakeSign(`Light baked${saved && doSave ? ' and saved' : ''} — ${perTileMs.length} tiles, ${Math.round(bytes / 1024)} KB`, false, 3600);
    return bakeInfo;
  } catch (e) {
    // put the old light back if the bake failed part way
    for (const [key, o] of old) {
      const t = world.tiles.get(key);
      if (!t) continue;
      if (o.bake !== undefined) t.bake = o.bake; else delete t.bake;
      if (o.bakeDecoded !== undefined) t.bakeDecoded = o.bakeDecoded; else delete t.bakeDecoded;
      if (o.vlight !== undefined) t.vlight = o.vlight; else delete t.vlight;
      t.vlightN = o.vlightN || 0;
      if (o.glight !== undefined) t.glight = o.glight; else delete t.glight;
      t.dirty = true;
    }
    view.refreshBakes(world);
    view.syncWorld(world);
    showBakeSign('Bake failed — map not changed', false, 3000);
    return null;
  } finally {
    baking = false;
  }
}

function clearAllBake() {
  if (baking) return { tiles: 0, stored: false };
  let n = 0;
  for (const t of world.tiles.values()) {
    if (t.bake || t.bakeDecoded || t.vlight || t.glight) {
      delete t.bake;
      delete t.bakeDecoded;
      delete t.vlight;
      t.vlightN = 0;
      delete t.glight;
      t.dirty = true;
      n++;
    }
  }
  view.refreshBakes(world);
  view.syncWorld(world);
  // strip the bake from the saved copy on this phone; the saved map itself stays
  let stored = false;
  try {
    const raw = localStorage.getItem(savedKey());
    if (raw) {
      const data = JSON.parse(raw);
      let hit = false;
      if (data && data.bake) { delete data.bake; hit = true; }
      if (data && data.w && data.w.tiles) {
        for (const key of Object.keys(data.w.tiles)) {
          const t = data.w.tiles[key];
          if (t && (t.vl || t.gl)) { delete t.vl; delete t.vn; delete t.gl; hit = true; }
        }
      }
      if (hit) {
        localStorage.setItem(savedKey(), JSON.stringify(data));
        stored = true;
      }
    }
  } catch (e) { /* nothing saved or not readable */ }
  bakeInfo = null;
  $('sheet').hidden = true;
  showBakeSign(n ? `Bake cleared — ${n} tiles` : 'No bake to clear', false, 2400);
  return { tiles: n, stored };
}

world.onEdit = (tile) => { dropBakeNear(tile.tx, tile.tz); };

const actions = {
  beverly() {
    if (hasWork()) { $('beverlyAsk').hidden = false; return; }
    loadBeverly();
  },
  beverlyGo() {
    hideBeverlyAsk();
    loadBeverly();
  },
  beverlyNo() {
    hideBeverlyAsk();
  },
  sample() {
    if (winEdit) exitWindowEdit();
    styleSel = null; styleAsk = null; view.styleSel = null;
    world.sampleScene();
    workTouched = true;
    view.syncCells(world);
    view.dirty = true;
    view.grassDirty = true;
    updateStylePanel();
    toast('Sample street loaded');
  },
  async save() {
    try {
      await saveNow();
      toast('Saved on this device');
    } catch (e) { toast('Could not save here'); }
  },
  load() {
    if (winEdit) exitWindowEdit();
    try {
      const raw = localStorage.getItem(savedKey());
      if (!raw) { toast('No saved world'); return; }
      const data = JSON.parse(raw);
      world.loadJSON(data.w);
      const nb = applyMapBake(data);
      workTouched = true;
      afterWorldChange();
      const hasWorldStyle = data.w && data.w.s != null;
      const oldStyle = data.style ? normalizeStyleKey(data.style) : 'chicago';
      if (!hasWorldStyle && oldStyle !== 'chicago') world.convertAllStyle(oldStyle);
      setStyle(normalizeStyleKey(world.defaultStyle || oldStyle));
      toast(nb ? `World loaded · ${nb} baked tiles` : 'World loaded');
    } catch (e) { toast('Could not load the saved world'); }
  },
  bake() { runBake(); },
  clearBake() { clearAllBake(); },
  clear() {
    if (winEdit) exitWindowEdit();
    world.beginStroke();
    world.clearAll();
    world.endStroke();
    workTouched = false;
    afterWorldChange();
    setStyle(world.defaultStyle || 'chicago');
    toast('World cleared');
  },
  hideTools() {
    $('sheet').hidden = true;
    setHide(true, 'tools');
  },
  hideAll() {
    $('sheet').hidden = true;
    setHide(true, 'all');
  },
  json() {
    download('studio-world.json', JSON.stringify(world.toJSON(), null, 1), 'application/json');
    toast('JSON exported');
  },
  obj() {
    const out = view.exportOBJ(world);
    download('studio-world.obj', out.text, 'text/plain');
    toast(`OBJ exported (${out.groundQuads} ground quads)`);
  },
};

// ---- wiring --------------------------------------------------------------
buildToolButtons();
buildEraSelect();
setTool('grass');
setMode('paint');

for (const b of document.querySelectorAll('#stylePanel [data-look]')) {
  b.addEventListener('click', () => chooseLook(b.dataset.look));
}
$('styleDone').addEventListener('click', () => setTool(lastTool && lastTool !== 'style' ? lastTool : 'grass'));
$('styleMoreBtn').addEventListener('click', () => {
  const more = $('styleMore');
  more.hidden = !more.hidden;
  $('styleMoreBtn').textContent = more.hidden ? 'More looks' : 'Fewer looks';
});
for (const b of document.querySelectorAll('#styleAsk [data-look-act]')) {
  b.addEventListener('click', () => applyStyleAction(b.dataset.lookAct, styleAsk ? styleAsk.key : null));
}
for (const b of document.querySelectorAll('#winPanel [data-win]')) {
  b.addEventListener('click', () => onWinButton(b.dataset.win, b.dataset.val));
}
for (const b of document.querySelectorAll('#roadSurf button')) {
  b.addEventListener('click', () => {
    state.roadSurf = Number(b.dataset.surf);
    for (const o of document.querySelectorAll('#roadSurf button')) o.classList.toggle('on', o === b);
  });
}
for (const b of document.querySelectorAll('#treeForm button')) {
  b.addEventListener('click', () => {
    state.treeForm = b.dataset.form;
    for (const o of document.querySelectorAll('#treeForm button')) o.classList.toggle('on', o === b);
  });
}
for (const b of document.querySelectorAll('#seasonPick button')) {
  b.addEventListener('click', () => {
    state.season = Number(b.dataset.season);
    for (const o of document.querySelectorAll('#seasonPick button')) o.classList.toggle('on', o === b);
  });
}
for (const b of document.querySelectorAll('#wallKind button')) {
  b.addEventListener('click', () => {
    state.wallKind = b.dataset.kind;
    for (const o of document.querySelectorAll('#wallKind button')) o.classList.toggle('on', o === b);
  });
}
$('size').addEventListener('input', (e) => {
  state.size[state.tool] = Number(e.target.value);
  $('sizeVal').textContent = e.target.value;
});
$('wallWidth').addEventListener('input', (e) => {
  state.wallWidth = Number(e.target.value);
  $('wallWidthVal').textContent = e.target.value;
});
$('era').addEventListener('change', (e) => { state.era = e.target.value; });
$('floorsUp').addEventListener('click', () => {
  state.floors = Math.min(6, state.floors + 1);
  $('floorsVal').textContent = state.floors;
});
$('floorsDown').addEventListener('click', () => {
  state.floors = Math.max(1, state.floors - 1);
  $('floorsVal').textContent = state.floors;
});
$('applyEra').addEventListener('click', () => {
  if (winEdit) exitWindowEdit();
  world.beginStroke();
  const n = world.applyEra(state.era);
  world.endStroke();
  if (n) workTouched = true;
  view.dirty = true;
  toast(n ? `Restyled ${n} buildings` : 'No buildings yet');
});
$('mode').addEventListener('click', () => setMode(state.mode === 'paint' ? 'camera' : 'paint'));
$('walk').addEventListener('click', () => setWalk(!state.walking));
$('undo').addEventListener('click', () => {
  if (winEdit) exitWindowEdit();
  if (world.undo()) afterWorldChange();
});
$('redo').addEventListener('click', () => {
  if (winEdit) exitWindowEdit();
  if (world.redo()) afterWorldChange();
});
$('btnShadow').addEventListener('click', () => {
  state.shadows = view.toggleShadows();
  $('btnShadow').setAttribute('aria-pressed', String(state.shadows));
});
$('menuBtn').addEventListener('click', () => { hideBeverlyAsk(); $('sheet').hidden = false; });
$('eye').addEventListener('click', () => { setHide(!state.hide.on, state.hide.mode); });
$('bakeStop').addEventListener('click', () => {
  if (!baking) return;
  bakeCancel = true;         // the loop stops before the next tile and changes nothing
  showBakeSign('Stopping…', false);
});
$('sheet').addEventListener('click', (e) => {
  const act = e.target.dataset && e.target.dataset.act;
  if (act) {
    if (act !== 'beverly' && act !== 'beverlyGo') hideBeverlyAsk();
    if (act === 'close') $('sheet').hidden = true;
    else actions[act]();
  } else if (e.target.id === 'sheet') {
    $('sheet').hidden = true;
    hideBeverlyAsk();
  }
});

window.addEventListener('resize', () => view.resize());
window.addEventListener('orientationchange', () => setTimeout(() => view.resize(), 120));

// ---- loop ----------------------------------------------------------------
let last = performance.now();
let hudTimer = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (state.walking) {
    // right camera stick: push right turns right, push up looks up
    view.walkStickLook(camVec.x, camVec.y, dt);
    let kx = 0, ky = 0;
    if (keys.has('r')) kx += 1;
    if (keys.has('l')) kx -= 1;
    if (keys.has('f')) ky += 1;
    if (keys.has('b')) ky -= 1;
    player.update(dt, { stick: stickVec, keys: { x: kx, y: ky } }, view.walkCam.yaw, {
      runLock: runLocked, keyRun: keys.has('run'), groundAt: walkGroundAt, blocked: walkBlocked,
    });
    view.target.set(player.pos.x, player.pos.y, player.pos.z);
  }
  view.render(world, dt);
  state.frameTimes.push(now);
  if (state.frameTimes.length > 240) state.frameTimes.shift();
  hudTimer += dt;
  if (hudTimer > 0.5) {
    hudTimer = 0;
    const s = view.stats || { calls: 0, tris: 0, tufts: 0 };
    const ms = medianFrameMs();
    const [tx, tz] = world.tileOf(view.target.x, view.target.z);
    $('stat').textContent = `tile ${tx},${tz} · ${ms.toFixed(1)} ms · ${s.tris} tris · ${s.tufts} tufts`;
  }
  requestAnimationFrame(frame);
}

function medianFrameMs() {
  const t = state.frameTimes;
  if (t.length < 4) return 16.7;
  const d = [];
  for (let i = 1; i < t.length; i++) d.push(t[i] - t[i - 1]);
  d.sort((a, b) => a - b);
  return d[Math.floor(d.length / 2)];
}

loadHud();
view.syncCells(world);
view.dirty = true;
requestAnimationFrame(frame);

// Test hook. The page works without it; the browser check uses it.
window.studio = {
  view, world, state,
  setStyle, setTool, setMode,
  load: (data) => { if (winEdit) exitWindowEdit(); world.loadJSON(data); afterWorldChange(); },
  loadSample: () => actions.sample(),
  loadBeverly: () => loadBeverly(),
  hasWork: () => hasWork(),
  bakeLight: () => runBake(),
  clearBake: () => clearAllBake(),
  baking: () => baking,
  cancelBake: () => { if (baking) bakeCancel = true; },
  bakeInfo: () => (bakeInfo ? { ...bakeInfo } : null),
  bakeState: () => {
    let stored = null;
    try {
      const raw = localStorage.getItem(savedKey());
      const d = raw ? JSON.parse(raw) : null;
      const b = d && d.bake;
      stored = { hasBake: !!b, savedBytes: raw ? raw.length : 0 };
      if (b) { stored.bakeTiles = Object.keys(b.tiles).length; stored.bakeKeys = Object.keys(b.tiles); }
    } catch (e) { stored = null; }
    return {
      baking,
      tiles: [...view.tileViews.values()].map((tv) => ({
        key: tv.key,
        on: tv.mat.uniforms.uBakeOn.value > 0.5,
        bytes: tv.tile && tv.tile.bake ? tv.tile.bake.length : 0,
        decoded: !!(tv.tile && tv.tile.bakeDecoded),
      })),
      stored,
      sign: $('bakeSign') && !$('bakeSign').hidden ? $('bakeText').textContent : '',
    };
  },
  exportOBJ: () => view.exportOBJ(world).text,
  exportJSON: () => JSON.stringify(world.toJSON()),
  winFrames: () => [...view.tileViews.values()].reduce((n, tv) => n + (tv.winFrames || 0), 0),
  applyEra: (id) => { if (winEdit) exitWindowEdit(); world.beginStroke(); world.applyEra(id); world.endStroke(); view.dirty = true; },
  chooseLook,
  styleAction: (act, key) => applyStyleAction(act, key),
  saveNow: () => saveNow(),
  styleState() {
    const sel = styleSelEntry();
    const panel = $('stylePanel');
    const ask = $('styleAsk');
    const rect = panel && !panel.hidden ? panel.getBoundingClientRect() : null;
    return {
      tool: state.tool,
      open: !!(panel && !panel.hidden),
      rect: rect ? { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height) } : null,
      defaultStyle: normalizeStyleKey(world.defaultStyle || state.style),
      viewStyle: view.styleKey,
      ask: styleAsk ? { ...styleAsk, open: !!(ask && !ask.hidden) } : null,
      selected: sel ? {
        itemIndex: sel.tile.items.indexOf(sel.item), kind: sel.item.kind, era: sel.item.era || '',
        x: sel.item.x, z: sel.item.z, style: sel.tile.itemStyleKey(sel.item),
      } : null,
      tiles: [...world.tiles.values()].map((t) => ({
        key: t.key, style: t.style || null, effective: t.styleKey,
        items: t.items.map((it) => ({ kind: it.kind, style: it.style || null, effective: t.itemStyleKey(it) })),
      })),
      views: [...view.tileViews.values()].map((tv) => ({
        key: tv.key, tileStyle: tv.tileStyle || null, meshes: (tv.solids || []).length, outlines: (tv.outlines || []).length,
      })),
      savedBytes: (() => { try { const raw = localStorage.getItem(savedKey()); return raw ? raw.length : 0; } catch (e) { return 0; } })(),
    };
  },
  windowEditState() {
    const panel = $('winPanel');
    if (!winEdit) return { editing: false, panel: panel ? !panel.hidden : false };
    const item = winEdit.item;
    const m = winMetrics(item);
    const walls = windowWalls(item, m.era, m.w, m.d, m.fh, m.h);
    const list = currentWindowList();
    const tile = world.tileAt(item.x, item.z);
    return {
      editing: true, panel: !panel.hidden, tool: state.tool,
      x: item.x, z: item.z, era: item.era, form: item.form || '',
      itemIndex: tile.items.indexOf(item), hasWinData: Array.isArray(item.win),
      sel: winEdit.sel, arm: winEdit.arm, msg: winEdit.msg,
      count: list.length,
      visible: list.filter((w) => windowFits(w, walls)).length,
      walls: Object.keys(walls),
      windows: list.map((w) => ({ ...w, fits: windowFits(w, walls) })),
      frontCount: list.filter((w) => walls[w.wall] && walls[w.wall].front).length,
    };
  },
  windowAction: (act, val) => onWinButton(act, val),
  windowScreen(index) {
    if (!winEdit) return null;
    const item = winEdit.item;
    const m = winMetrics(item);
    const walls = windowWalls(item, m.era, m.w, m.d, m.fh, m.h);
    const list = currentWindowList();
    const win = list[index];
    if (!win) return null;
    const c = windowWorldCenter(item, win, walls);
    if (!c) return null;
    const p = view.project(c[0], c[1], c[2]);
    return { px: p[0], py: p[1], behind: p[2] < -1 || p[2] > 1, world: c, wall: win.wall };
  },
  stats() {
    const s = view.stats || {};
    return { ms: medianFrameMs(), calls: s.calls, tris: s.tris, tufts: s.tufts, flowers: s.flowers, labels: STYLE_LABEL };
  },
  setTarget(x, z) { view.target.set(x, 0, z); view.clampTarget(); view.grassDirty = true; },
  setNear: (v) => { view.nearTrees = v; view.dirty = true; },
  setHide,
  hud: () => ({ ...state.hide, bodyClasses: [...document.body.classList] }),
  setDist(d) { view.dist = d; },
  resize: () => view.resize(),
  tileId: () => world.tileOf(view.target.x, view.target.z),
  setLoadRadius: (r) => { view.loadRadius = r; view.dirty = true; },
  tileKeys: () => [...world.tiles.keys()],
  loadedKeys: () => [...view.tileViews.keys()],
  player,
  setWalk,
  walking: () => state.walking,
  playerState: () => ({
    walking: state.walking, kind: player.kind, loaded: player.loaded, clips: player.clipNames,
    x: player.pos.x, y: player.pos.y, z: player.pos.z, yaw: player.yaw, speed: player.speed,
    running: player.running, phase: player.phase, visible: player.group.visible, tris: player.tris,
    height: player.height, bodyScale: player.bodyScale, sourceHeight: player.sourceHeight, footOffset: player.footOffset,
    runLocked, stick: { x: stickVec.x, y: stickVec.y }, camStick: { x: camVec.x, y: camVec.y }, el: view.walkCam.el,
    weights: { ...player.weights }, clip: player.currentClip,
    meshes: player.meshes ? player.meshes.length : 0,
    cam: { x: view.camera.position.x, y: view.camera.position.y, z: view.camera.position.z, yaw: view.walkCam.yaw, el: view.walkCam.el },
    target: [view.target.x, view.target.z],
  }),
};
