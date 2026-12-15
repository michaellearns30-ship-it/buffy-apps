// Link builders and SRT timer logic. No DOM, no network, no storage.
// Used by app.js in the browser and by the Node tests.

export const SHOPFLOOR_BASE = 'https://shopfloor.jbhunt.com/shopfloor/';

export const ACTION_NAMES = Object.freeze({
  start: 'Start Job',
  pause: 'Pause Job',
  complete: 'Complete Job',
  reassign: 'Reassign Job',
  updateStatus: 'Update Status',
  addPart: 'Add Part',
  openWorkOrder: 'Open Work Order',
  mainPage: 'Main Page',
});

export const DEFAULT_SRT_MINUTES = 50;
export const DEFAULT_WARNING_MINUTES = 2;
export const TIMER_LIMITS = Object.freeze({
  srtMin: 1,
  srtMax: 480,
  warningMin: 0,
  warningMax: 120,
});

const CENTRAL_TIME_ZONE = 'America/Chicago';

const centralPartsFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: CENTRAL_TIME_ZONE,
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
  timeZoneName: 'longOffset',
});

const centralZoneNameFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: CENTRAL_TIME_ZONE,
  timeZoneName: 'long',
});

function partValue(parts, type, fallback = '') {
  for (const part of parts) {
    if (part.type === type) return part.value;
  }
  return fallback;
}

/**
 * Format an instant like the ShopFloor tempKey example, in Central time:
 * "Tue Dec 15 2026 14:05:13 GMT-0600 (Central Standard Time)"
 * Day and hour have no leading zero. Minutes and seconds always have two digits.
 */
export function formatCentralTime(date = new Date()) {
  const value = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(value.getTime())) {
    throw new TypeError('formatCentralTime needs a valid date.');
  }
  const parts = centralPartsFormatter.formatToParts(value);
  const zoneParts = centralZoneNameFormatter.formatToParts(value);
  const weekday = partValue(parts, 'weekday');
  const month = partValue(parts, 'month');
  const day = String(Number(partValue(parts, 'day', '1')));
  const year = partValue(parts, 'year');
  const hour = String(Number(partValue(parts, 'hour', '0')));
  const minute = partValue(parts, 'minute', '00');
  const second = partValue(parts, 'second', '00');
  const offset = partValue(parts, 'timeZoneName').replace(/\u2212/g, '-').replace(':', '');
  const zoneName = partValue(zoneParts, 'timeZoneName', 'Central Time');
  return `${weekday} ${month} ${day} ${year} ${hour}:${minute}:${second} ${offset} (${zoneName})`;
}

/** Encode the time the way the real links do: spaces become %20, the rest stays. */
export function encodeTempKey(timeString) {
  return String(timeString).replaceAll(' ', '%20');
}

function requireValue(value, message) {
  if (!value) throw new Error(message);
  return value;
}

/**
 * Build a ShopFloor link at the moment of the tap.
 * Time is built from `now` in Central time and encoded with %20 for spaces.
 * start and mainPage need no work order. Every other action needs its numbers.
 */
export function buildLink(action, options = {}) {
  const now = options.now instanceof Date ? options.now : new Date(options.now ?? Date.now());
  const time = encodeTempKey(formatCentralTime(now));
  const workOrder = encodeURIComponent(String(options.workOrder ?? '').trim());
  const parentWorkOrder = encodeURIComponent(String(options.parentWorkOrder ?? '').trim());
  const comments = encodeURIComponent(String(options.comments ?? '').trim());

  switch (action) {
    case 'start':
      return `${SHOPFLOOR_BASE}workorder.do`;

    case 'mainPage':
      return `${SHOPFLOOR_BASE}mainpage.do?action=login`;

    case 'pause':
      requireValue(workOrder, 'Enter a work order number first.');
      return `${SHOPFLOOR_BASE}preparePauseWorkOrder.do?overrideHNF=true&workOrderNumber=${workOrder}&tempKey=${time}`;

    case 'complete':
      requireValue(workOrder, 'Enter a work order number first.');
      return `${SHOPFLOOR_BASE}workorder.do?overrideHNF=true&method=viewStatusToUseForComplete&workOrderNumber=${workOrder}&completeComments=${comments}&tempKey=${time}`;

    case 'reassign':
      requireValue(workOrder, 'Enter a work order number first.');
      return `${SHOPFLOOR_BASE}workorder.do?overrideHNF=true&method=viewJobsForReassign&workOrderNumber=${workOrder}&tempKey=${time}`;

    case 'updateStatus':
      requireValue(workOrder, 'Enter a work order number first.');
      return `${SHOPFLOOR_BASE}workorder.do?overrideHNF=true&method=viewStatusToUseForUpdate&workOrderNumber=${workOrder}&tempKey=${time}&workOrder.reconciliationVO.invoiceStatus=&itemListSize=0`;

    case 'openWorkOrder':
      requireValue(workOrder, 'Enter a work order number first.');
      return `${SHOPFLOOR_BASE}workorder.do?method=forwardDetails&printDetailsFlag=&workOrderNumber=${workOrder}`;

    case 'addPart':
      requireValue(parentWorkOrder, 'Enter a parent work order number first.');
      return `${SHOPFLOOR_BASE}workordercreate.do?method=forwardToCreateScreenUsingAddNewJobButton&woNum=${parentWorkOrder}&tempDate=${time}`;

    default:
      throw new Error(`Unknown ShopFloor action: ${String(action)}`);
  }
}

// ---------------------------------------------------------------------------
// Timer
// ---------------------------------------------------------------------------

function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function clampInteger(value, min, max, fallback) {
  return Math.round(clampNumber(value, min, max, fallback));
}

function toEpochMs(now) {
  const value = now instanceof Date ? now.getTime() : Number(now);
  return Number.isFinite(value) ? value : Date.now();
}

function effectiveWarningMs(state) {
  const durationMs = state.durationSec * 1000;
  return Math.min(Math.max(0, state.warningSec * 1000), durationMs);
}

export function createTimerState(options = {}) {
  const srtMinutes = clampInteger(
    options.srtMinutes ?? DEFAULT_SRT_MINUTES,
    TIMER_LIMITS.srtMin,
    TIMER_LIMITS.srtMax,
    DEFAULT_SRT_MINUTES,
  );
  const warningMinutes = clampInteger(
    options.warningMinutes ?? DEFAULT_WARNING_MINUTES,
    TIMER_LIMITS.warningMin,
    TIMER_LIMITS.warningMax,
    DEFAULT_WARNING_MINUTES,
  );
  const durationSec = srtMinutes * 60;
  const warningSec = warningMinutes * 60;
  const mode = options.mode === 'up' ? 'up' : 'down';

  let status = ['idle', 'running', 'paused', 'alarm'].includes(options.status) ? options.status : 'idle';
  let startedAt = Number.isFinite(options.startedAt) ? options.startedAt : null;
  let elapsedBeforeMs = clampNumber(options.elapsedBeforeMs ?? 0, 0, durationSec * 1000, 0);

  if (status === 'running' && startedAt === null) status = 'idle';
  if (status === 'idle') {
    startedAt = null;
    elapsedBeforeMs = 0;
  }
  if (status === 'alarm') {
    startedAt = null;
    elapsedBeforeMs = durationSec * 1000;
  }

  const isIdle = status === 'idle';
  return {
    status,
    mode,
    durationSec,
    warningSec,
    startedAt,
    elapsedBeforeMs,
    warningFired: isIdle ? false : Boolean(options.warningFired),
    warningDismissed: isIdle ? false : Boolean(options.warningDismissed),
  };
}

/** Elapsed time in ms. A running timer uses wall-clock time, so hidden tabs stay accurate. */
export function elapsedAt(state, now = Date.now()) {
  const elapsedBefore = Math.max(0, Number(state.elapsedBeforeMs) || 0);
  if (state.status !== 'running' || !Number.isFinite(state.startedAt)) return elapsedBefore;
  return elapsedBefore + Math.max(0, toEpochMs(now) - state.startedAt);
}

/** Move a running timer into warning or alarm when wall-clock time reaches it. */
export function advanceTimer(state, now = Date.now()) {
  if (state.status !== 'running') return state;
  const nowMs = toEpochMs(now);
  const durationMs = state.durationSec * 1000;
  const elapsed = elapsedAt(state, nowMs);

  if (elapsed >= durationMs) {
    return { ...state, status: 'alarm', startedAt: null, elapsedBeforeMs: durationMs, warningFired: true };
  }

  const warningMs = effectiveWarningMs(state);
  if (!state.warningFired && warningMs > 0 && elapsed >= durationMs - warningMs) {
    return { ...state, warningFired: true };
  }
  return state;
}

export function startTimer(state, now = Date.now()) {
  if (state.status === 'running' || state.status === 'alarm') return state;
  const nowMs = toEpochMs(now);
  if (state.status === 'paused') {
    return { ...state, status: 'running', startedAt: nowMs };
  }
  return {
    ...state,
    status: 'running',
    startedAt: nowMs,
    elapsedBeforeMs: 0,
    warningFired: false,
    warningDismissed: false,
  };
}

export function pauseTimer(state, now = Date.now()) {
  if (state.status === 'idle' || state.status === 'paused') return state;
  const nowMs = toEpochMs(now);
  const current = advanceTimer(state, nowMs);
  if (current.status !== 'running' && current.status !== 'alarm') return current;
  const elapsed = Math.min(current.durationSec * 1000, elapsedAt(current, nowMs));
  return { ...current, status: 'paused', startedAt: null, elapsedBeforeMs: elapsed };
}

export function stopTimer(state) {
  return {
    ...state,
    status: 'idle',
    startedAt: null,
    elapsedBeforeMs: 0,
    warningFired: false,
    warningDismissed: false,
  };
}

export function dismissWarning(state, now = Date.now()) {
  if (state.status !== 'running') return state;
  const current = advanceTimer(state, now);
  if (current.status !== 'running') return current;
  const warningMs = effectiveWarningMs(current);
  if (warningMs <= 0 || elapsedAt(current, now) < current.durationSec * 1000 - warningMs) return current;
  return { ...current, warningDismissed: true };
}

/** Settings can only change while the timer is idle. Active runs are never reset by a settings edit. */
export function applyTimerSettings(state, settings = {}) {
  if (state.status !== 'idle') return state;
  return createTimerState({
    srtMinutes: settings.srtMinutes ?? state.durationSec / 60,
    warningMinutes: settings.warningMinutes ?? state.warningSec / 60,
    mode: settings.mode ?? state.mode,
  });
}

export function serializeTimer(state) {
  return JSON.stringify(state);
}

/** Restore and catch up a saved timer. Bad data falls back to a fresh timer, never a crash. */
export function restoreTimer(raw, now = Date.now()) {
  let parsed = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return createTimerState();
    }
  }
  if (!parsed || typeof parsed !== 'object') return createTimerState();

  const durationSec = clampInteger(parsed.durationSec, TIMER_LIMITS.srtMin * 60, TIMER_LIMITS.srtMax * 60, DEFAULT_SRT_MINUTES * 60);
  const warningSec = clampInteger(parsed.warningSec, TIMER_LIMITS.warningMin * 60, TIMER_LIMITS.warningMax * 60, DEFAULT_WARNING_MINUTES * 60);
  const state = createTimerState({
    srtMinutes: durationSec / 60,
    warningMinutes: warningSec / 60,
    mode: parsed.mode,
    status: parsed.status,
    startedAt: parsed.startedAt,
    elapsedBeforeMs: parsed.elapsedBeforeMs,
    warningFired: parsed.warningFired,
    warningDismissed: parsed.warningDismissed,
  });
  return advanceTimer(state, toEpochMs(now));
}

/**
 * What the screen should show right now.
 * phases: idle | running | warning | warning-dismissed | paused | paused-timeup | alarm
 */
export function getTimerView(state, now = Date.now()) {
  const nowMs = toEpochMs(now);
  const durationMs = state.durationSec * 1000;
  const warningMs = effectiveWarningMs(state);
  const rawElapsed = state.status === 'idle' ? 0 : elapsedAt(state, nowMs);
  const elapsedMs = Math.min(Math.max(0, rawElapsed), durationMs);
  const remainingMs = Math.max(0, durationMs - rawElapsed);

  let phase;
  if (state.status === 'idle') {
    phase = 'idle';
  } else if (state.status === 'paused') {
    phase = elapsedMs >= durationMs ? 'paused-timeup' : 'paused';
  } else if (state.status === 'alarm') {
    phase = 'alarm';
  } else if (rawElapsed >= durationMs) {
    phase = 'alarm';
  } else if (warningMs > 0 && rawElapsed >= durationMs - warningMs) {
    phase = state.warningDismissed ? 'warning-dismissed' : 'warning';
  } else {
    phase = 'running';
  }

  let displayMs;
  if (state.mode === 'down') {
    displayMs = state.status === 'idle' ? durationMs : remainingMs;
  } else {
    displayMs = elapsedMs;
  }

  let displaySec;
  if (state.mode === 'down' && state.status !== 'idle') {
    displaySec = Math.ceil(displayMs / 1000);
  } else {
    displaySec = Math.floor(displayMs / 1000);
  }
  if (phase === 'alarm' || phase === 'paused-timeup') {
    displaySec = state.mode === 'down' ? 0 : Math.floor(durationMs / 1000);
  }

  return {
    phase,
    elapsedMs,
    remainingMs,
    displayMs,
    displaySec,
    remainingSec: Math.ceil(remainingMs / 1000),
    durationMs,
    warningMs,
    progress: durationMs > 0 ? Math.min(1, Math.max(0, elapsedMs / durationMs)) : 0,
    isIdle: state.status === 'idle',
    isRunning: state.status === 'running',
    isPaused: state.status === 'paused',
    isAlarm: phase === 'alarm',
  };
}

/** Seconds to MM:SS, or H:MM:SS from one hour up. */
export function formatClock(totalSeconds) {
  const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  const pad = (value) => String(value).padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(rest)}` : `${pad(minutes)}:${pad(rest)}`;
}
