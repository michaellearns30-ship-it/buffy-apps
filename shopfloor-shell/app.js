import {
  ACTION_NAMES,
  SHOPFLOOR_BASE,
  advanceTimer,
  applyTimerSettings,
  buildLink,
  createTimerState,
  dismissWarning,
  formatClock,
  getTimerView,
  pauseTimer,
  restoreTimer,
  startTimer,
  stopTimer,
} from './core.js';

const STORAGE_KEY = 'shopfloorShell.v1';
const TICK_MS = 250;
const ALARM_PULSE_MS = 2500;
const WARNING_VIBRATE = [220, 100, 220];
const ALARM_VIBRATE = [500, 180, 500, 180, 700];
const NEEDS_WORK_ORDER = new Set(['pause', 'complete', 'reassign', 'updateStatus', 'openWorkOrder']);

const el = {
  alertBanner: document.getElementById('alertBanner'),
  alertKicker: document.getElementById('alertKicker'),
  alertTitle: document.getElementById('alertTitle'),
  alertBtn: document.getElementById('alertBtn'),
  centralClock: document.getElementById('centralClock'),
  timerFace: document.getElementById('timerFace'),
  timerReadout: document.getElementById('timerReadout'),
  timerCaption: document.getElementById('timerCaption'),
  timerState: document.getElementById('timerState'),
  progressBar: document.getElementById('progressBar'),
  startBtn: document.getElementById('startBtn'),
  pauseBtn: document.getElementById('pauseBtn'),
  stopBtn: document.getElementById('stopBtn'),
  srtMinutes: document.getElementById('srtMinutes'),
  warningMinutes: document.getElementById('warningMinutes'),
  timerMode: document.getElementById('timerMode'),
  settingsHint: document.getElementById('settingsHint'),
  workOrder: document.getElementById('workOrder'),
  parentWorkOrder: document.getElementById('parentWorkOrder'),
  completeComments: document.getElementById('completeComments'),
  formMessage: document.getElementById('formMessage'),
  actions: [...document.querySelectorAll('[data-action]')],
  offlineStatus: document.getElementById('offlineStatus'),
  storageNote: document.getElementById('storageNote'),
};

const centralClockFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Chicago',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function sanitizeWorkOrder(value) {
  return String(value ?? '').replace(/\D+/g, '').slice(0, 20);
}

function sanitizeComment(value) {
  return String(value ?? '').slice(0, 200);
}

function showStorageNote() {
  if (el.storageNote) el.storageNote.hidden = false;
}

function readStore() {
  let raw;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    showStorageNote();
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Sound and vibration. Sound is generated in the browser; there are no audio files.
// ---------------------------------------------------------------------------

function createAudioAlarm() {
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  let ctx = null;
  let armedDeadline = null;
  let pendingWarningAt = null;
  let scheduled = null;
  let scheduledWarning = null;
  let warningScheduled = false;
  let armToken = 0;
  let alarmBuffer = null;
  let warningBuffer = null;

  function ensureContext() {
    if (!AudioCtor) return null;
    if (!ctx) {
      try {
        ctx = new AudioCtor();
      } catch {
        ctx = null;
      }
    }
    return ctx;
  }

  function makeBuffer(segments, totalSeconds) {
    const c = ensureContext();
    if (!c) return null;
    try {
      const sampleRate = c.sampleRate;
      const buffer = c.createBuffer(1, Math.max(1, Math.ceil(sampleRate * totalSeconds)), sampleRate);
      const data = buffer.getChannelData(0);
      for (const [start, end, frequency] of segments) {
        const from = Math.floor(start * sampleRate);
        const to = Math.min(data.length, Math.floor(end * sampleRate));
        const length = to - from;
        for (let i = 0; i < length; i++) {
          const fadeIn = Math.min(1, i / Math.max(1, sampleRate * 0.012));
          const fadeOut = Math.min(1, (length - i) / Math.max(1, sampleRate * 0.03));
          const envelope = Math.min(fadeIn, fadeOut);
          data[from + i] = Math.sin(2 * Math.PI * frequency * (i / sampleRate)) * 0.32 * envelope;
        }
      }
      return buffer;
    } catch {
      return null;
    }
  }

  function bufferFor(kind) {
    if (kind === 'alarm') {
      if (!alarmBuffer) {
        // Three rising beeps, then a short gap. The buffer loops, so it keeps trying.
        alarmBuffer = makeBuffer(
          [
            [0, 0.18, 880],
            [0.24, 0.42, 880],
            [0.5, 0.95, 1040],
          ],
          2.4,
        );
      }
      return alarmBuffer;
    }
    if (!warningBuffer) {
      warningBuffer = makeBuffer(
        [
          [0, 0.16, 660],
          [0.24, 0.4, 660],
        ],
        0.8,
      );
    }
    return warningBuffer;
  }

  function stopSource() {
    if (!scheduled) return;
    const source = scheduled;
    scheduled = null;
    source.onended = null;
    try {
      source.stop();
    } catch {
      // It may not have started yet.
    }
    try {
      source.disconnect();
    } catch {
      // Already disconnected.
    }
  }

  function stopWarningSource() {
    warningScheduled = false;
    if (!scheduledWarning) return;
    const source = scheduledWarning;
    scheduledWarning = null;
    source.onended = null;
    try {
      source.stop();
    } catch {
      // It may not have started yet.
    }
    try {
      source.disconnect();
    } catch {
      // Already disconnected.
    }
  }

  function scheduleArmed() {
    const c = ctx;
    if (!c || c.state !== 'running' || armedDeadline === null) return;

    if (!scheduled) {
      const alarmBufferForSchedule = bufferFor('alarm');
      if (alarmBufferForSchedule) {
        const delaySeconds = Math.max(0, armedDeadline - Date.now()) / 1000;
        const source = c.createBufferSource();
        source.buffer = alarmBufferForSchedule;
        source.loop = true;
        source.connect(c.destination);
        try {
          source.start(c.currentTime + delaySeconds);
          scheduled = source;
          source.onended = () => {
            if (scheduled === source) scheduled = null;
          };
        } catch {
          try {
            source.disconnect();
          } catch {
            // Nothing to clean up.
          }
        }
      }
    }

    if (!warningScheduled && pendingWarningAt !== null) {
      if (pendingWarningAt <= Date.now()) {
        pendingWarningAt = null;
      } else {
        const warningBufferForSchedule = bufferFor('warning');
        if (warningBufferForSchedule) {
          const delaySeconds = Math.max(0, pendingWarningAt - Date.now()) / 1000;
          const source = c.createBufferSource();
          source.buffer = warningBufferForSchedule;
          source.connect(c.destination);
          try {
            source.start(c.currentTime + delaySeconds);
            scheduledWarning = source;
            warningScheduled = true;
            source.onended = () => {
              if (scheduledWarning === source) scheduledWarning = null;
            };
          } catch {
            try {
              source.disconnect();
            } catch {
              // Nothing to clean up.
            }
          }
        }
      }
    }
  }

  /**
   * Reserve the background warning beep and alarm loop for exact wall-clock times.
   * warningAtMs is null when no warning beep is needed.
   */
  function armAlarm(deadlineMs, warningAtMs = null) {
    armedDeadline = deadlineMs;
    pendingWarningAt = Number.isFinite(warningAtMs) ? warningAtMs : null;
    stopSource();
    stopWarningSource();
    const c = ensureContext();
    if (!c) return;
    const token = ++armToken;
    const tryResume = () => {
      if (token !== armToken) return;
      if (c.state === 'running') {
        scheduleArmed();
      } else {
        c.resume()
          .then(() => {
            if (token === armToken) scheduleArmed();
          })
          .catch(() => {});
      }
    };
    tryResume();
  }

  /** Call from a tap to let Chrome start audio, and to schedule a restored timer. */
  function unlock() {
    const c = ensureContext();
    if (!c) return;
    if (c.state === 'running') {
      scheduleArmed();
      return;
    }
    c.resume()
      .then(() => scheduleArmed())
      .catch(() => {});
  }

  function disarm() {
    armedDeadline = null;
    pendingWarningAt = null;
    armToken += 1;
    stopSource();
    stopWarningSource();
  }

  function hasScheduledAlarm() {
    return Boolean(scheduled) && Boolean(ctx) && ctx.state === 'running';
  }

  function hasScheduledWarning() {
    return warningScheduled && Boolean(ctx) && ctx.state === 'running';
  }

  function play(kind) {
    const c = ensureContext();
    if (!c) return;
    const buffer = bufferFor(kind);
    if (!buffer) return;
    const start = () => {
      if (c.state !== 'running') return;
      try {
        const source = c.createBufferSource();
        source.buffer = buffer;
        source.connect(c.destination);
        source.onended = () => {
          try {
            source.disconnect();
          } catch {
            // Already disconnected.
          }
        };
        source.start();
      } catch {
        // Audio is blocked or unavailable. The visual alarm still runs.
      }
    };
    if (c.state === 'running') {
      start();
    } else {
      c.resume().catch(() => {});
    }
  }

  return {
    armAlarm,
    unlock,
    disarm,
    hasScheduledAlarm,
    hasScheduledWarning,
    playWarningBurst: () => play('warning'),
    playAlarmBurst: () => play('alarm'),
  };
}

const audio = createAudioAlarm();

function vibrate(pattern) {
  try {
    if (typeof navigator.vibrate === 'function') navigator.vibrate(pattern);
  } catch {
    // Vibration is not available in every browser.
  }
}

// ---------------------------------------------------------------------------
// State and persistence
// ---------------------------------------------------------------------------

const stored = readStore();
let workOrder = sanitizeWorkOrder(stored?.workOrder);
let parentWorkOrder = sanitizeWorkOrder(stored?.parentWorkOrder);
let completeComments = sanitizeComment(stored?.completeComments);
const storedTimerRaw = stored?.timer && typeof stored.timer === 'object' ? stored.timer : null;
const storedWarningFired = Boolean(storedTimerRaw?.warningFired);

let timer = storedTimerRaw ? restoreTimer(storedTimerRaw, Date.now()) : createTimerState();
let pendingInitialWarning = false;
if (storedTimerRaw) {
  const view = getTimerView(timer, Date.now());
  pendingInitialWarning = view.phase === 'warning' && !storedWarningFired;
}

let alarmRingActive = false;
let nextAlarmPulseAt = 0;
let lastClockSecond = -1;
let lastLinkSecond = -1;

function persist() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        workOrder,
        parentWorkOrder,
        completeComments,
        timer,
      }),
    );
  } catch {
    showStorageNote();
  }
}

function hydrateInputs() {
  el.workOrder.value = workOrder;
  el.parentWorkOrder.value = parentWorkOrder;
  el.completeComments.value = completeComments;
  el.srtMinutes.value = String(Math.round(timer.durationSec / 60));
  el.warningMinutes.value = String(Math.round(timer.warningSec / 60));
  el.timerMode.value = timer.mode;
}

// ---------------------------------------------------------------------------
// Messages and link previews
// ---------------------------------------------------------------------------

function showFormMessage(text, kind = 'info') {
  el.formMessage.textContent = text;
  if (text) el.formMessage.dataset.kind = kind;
  else delete el.formMessage.dataset.kind;
}

function clearFormError() {
  if (el.formMessage.dataset.kind === 'error') showFormMessage('');
}

function refreshPreviewLinks(nowMs) {
  const now = new Date(nowMs);
  for (const anchor of el.actions) {
    try {
      anchor.href = buildLink(anchor.dataset.action, {
        workOrder,
        parentWorkOrder,
        comments: completeComments,
        now,
      });
    } catch {
      anchor.href = SHOPFLOOR_BASE;
    }
  }
}

// ---------------------------------------------------------------------------
// Timer rendering and tick
// ---------------------------------------------------------------------------

function renderCentralClock(nowMs) {
  const second = Math.floor(nowMs / 1000);
  if (second === lastClockSecond) return;
  lastClockSecond = second;
  el.centralClock.textContent = centralClockFormatter.format(new Date(nowMs));
}

function getCaption(view) {
  const durationMin = Math.round(timer.durationSec / 60);
  const warningMin = Math.round(timer.warningSec / 60);
  const left = formatClock(view.remainingSec);
  const warningText = warningMin > 0 ? `warn at ${warningMin} min left` : 'warning off';

  switch (view.phase) {
    case 'idle':
      return {
        caption: timer.mode === 'down' ? `${durationMin} min SRT · counts down` : `0 min elapsed · SRT ${durationMin} min`,
        state: 'READY',
      };
    case 'running':
      return {
        caption: timer.mode === 'down' ? `${durationMin} min SRT · ${warningText}` : `Elapsed · SRT ${durationMin} min · ${warningText}`,
        state: 'RUNNING',
      };
    case 'warning':
      return { caption: `${left} left · warning`, state: 'TIME IS CLOSE' };
    case 'warning-dismissed':
      return { caption: `${left} left · warning acknowledged`, state: 'TIME IS CLOSE' };
    case 'paused':
      return {
        caption: timer.mode === 'down' ? `${left} left · paused` : `${formatClock(view.displaySec)} elapsed · paused`,
        state: 'PAUSED',
      };
    case 'paused-timeup':
      return { caption: 'Time was up · tap Resume or Stop', state: 'TIME UP' };
    case 'alarm':
      return {
        caption: timer.mode === 'down' ? 'Time is up · stop the alarm' : `${durationMin}:00 reached · time is up`,
        state: 'TIME IS UP',
      };
    default:
      return { caption: '', state: '' };
  }
}

function renderBanner(view) {
  const showBanner = view.phase === 'warning' || view.phase === 'alarm';
  if (!showBanner) {
    if (!el.alertBanner.hidden) el.alertBanner.hidden = true;
    return;
  }
  const kind = view.phase === 'alarm' ? 'alarm' : 'warning';
  if (el.alertBanner.dataset.alert !== kind) el.alertBanner.dataset.alert = kind;
  const kicker = kind === 'alarm' ? 'SRT ALARM · TIME IS UP' : 'SRT WARNING · TIME IS CLOSE';
  const title = kind === 'alarm' ? 'Time is up' : `${formatClock(view.remainingSec)} left`;
  const button = kind === 'alarm' ? 'STOP ALARM' : 'OK';
  if (el.alertKicker.textContent !== kicker) el.alertKicker.textContent = kicker;
  if (el.alertTitle.textContent !== title) el.alertTitle.textContent = title;
  if (el.alertBtn.textContent !== button) el.alertBtn.textContent = button;
  el.alertBtn.setAttribute('aria-label', kind === 'alarm' ? 'Stop alarm and reset timer' : 'Dismiss warning');
  if (el.alertBanner.hidden) el.alertBanner.hidden = false;
}

function render(nowMs) {
  const view = getTimerView(timer, nowMs);
  const clockText = formatClock(view.displaySec);
  const { caption, state: stateLabel } = getCaption(view);

  if (el.timerFace.dataset.phase !== view.phase) el.timerFace.dataset.phase = view.phase;
  if (el.timerReadout.textContent !== clockText) el.timerReadout.textContent = clockText;
  if (el.timerCaption.textContent !== caption) el.timerCaption.textContent = caption;
  if (el.timerState.textContent !== stateLabel) el.timerState.textContent = stateLabel;

  el.progressBar.value = Math.round(view.progress * 1000) / 10;

  const isIdle = timer.status === 'idle';
  const isPaused = timer.status === 'paused';
  const isRunning = timer.status === 'running';
  const isAlarm = timer.status === 'alarm';

  const startLabel = isPaused ? 'Resume' : 'Start';
  if (el.startBtn.textContent !== startLabel) el.startBtn.textContent = startLabel;
  el.startBtn.disabled = !(isIdle || isPaused);
  el.pauseBtn.disabled = !(isRunning || isAlarm);
  el.stopBtn.disabled = isIdle;
  el.srtMinutes.disabled = !isIdle;
  el.warningMinutes.disabled = !isIdle;
  el.timerMode.disabled = !isIdle;

  renderBanner(view);

  const title =
    view.phase === 'alarm'
      ? 'TIME IS UP · ShopFloor Shell'
      : view.phase === 'warning'
        ? `${formatClock(view.remainingSec)} left · ShopFloor Shell`
        : isRunning
          ? `${clockText} · ShopFloor Shell`
          : 'ShopFloor Shell';
  if (document.title !== title) document.title = title;

  renderCentralClock(nowMs);
  const second = Math.floor(nowMs / 1000);
  if (second !== lastLinkSecond) {
    lastLinkSecond = second;
    refreshPreviewLinks(nowMs);
  }
}

function tick() {
  const now = Date.now();
  const before = timer;
  timer = advanceTimer(timer, now);
  if (timer !== before) persist();

  const view = getTimerView(timer, now);

  if (pendingInitialWarning) {
    pendingInitialWarning = false;
    if (view.phase === 'warning') {
      audio.playWarningBurst();
      vibrate(WARNING_VIBRATE);
    }
  }

  if (!before.warningFired && timer.warningFired && view.phase === 'warning') {
    if (!audio.hasScheduledWarning()) audio.playWarningBurst();
    vibrate(WARNING_VIBRATE);
  }

  if (view.phase === 'alarm') {
    if (!alarmRingActive) {
      alarmRingActive = true;
      nextAlarmPulseAt = now;
    }
    if (now >= nextAlarmPulseAt) {
      if (!audio.hasScheduledAlarm()) audio.playAlarmBurst();
      vibrate(ALARM_VIBRATE);
      nextAlarmPulseAt = now + ALARM_PULSE_MS;
    }
  } else if (alarmRingActive) {
    alarmRingActive = false;
    nextAlarmPulseAt = 0;
    vibrate(0);
  }

  render(now);
}

function stopAlarmAndReset() {
  audio.disarm();
  alarmRingActive = false;
  nextAlarmPulseAt = 0;
  vibrate(0);
  timer = stopTimer(timer);
  persist();
  tick();
}

// ---------------------------------------------------------------------------
// Controls
// ---------------------------------------------------------------------------

function commitSettingsFromInputs() {
  if (timer.status !== 'idle') return;
  const srtRaw = el.srtMinutes.value.trim();
  const warningRaw = el.warningMinutes.value.trim();
  if (/^\d+$/.test(srtRaw) && /^\d+$/.test(warningRaw)) {
    timer = applyTimerSettings(timer, {
      srtMinutes: Number(srtRaw),
      warningMinutes: Number(warningRaw),
      mode: el.timerMode.value,
    });
  }
  el.srtMinutes.value = String(Math.round(timer.durationSec / 60));
  el.warningMinutes.value = String(Math.round(timer.warningSec / 60));
  el.timerMode.value = timer.mode;
}

function handleSettingsInput() {
  if (timer.status !== 'idle') return;
  const srtRaw = el.srtMinutes.value.trim();
  const warningRaw = el.warningMinutes.value.trim();
  if (!/^\d+$/.test(srtRaw) || !/^\d+$/.test(warningRaw)) return;
  timer = applyTimerSettings(timer, {
    srtMinutes: Number(srtRaw),
    warningMinutes: Number(warningRaw),
    mode: el.timerMode.value,
  });
  persist();
  tick();
}

el.startBtn.addEventListener('click', () => {
  if (!(timer.status === 'idle' || timer.status === 'paused')) return;
  commitSettingsFromInputs();
  const now = Date.now();
  timer = startTimer(timer, now);
  audio.unlock();
  const remainingMs = Math.max(0, timer.durationSec * 1000 - timer.elapsedBeforeMs);
  let warningAt = null;
  if (!timer.warningFired && timer.warningSec > 0) {
    const candidate = now + remainingMs - timer.warningSec * 1000;
    if (candidate > now) warningAt = candidate;
  }
  audio.armAlarm(now + remainingMs, warningAt);
  persist();
  tick();
});

el.pauseBtn.addEventListener('click', () => {
  if (!(timer.status === 'running' || timer.status === 'alarm')) return;
  audio.disarm();
  alarmRingActive = false;
  nextAlarmPulseAt = 0;
  vibrate(0);
  timer = pauseTimer(timer, Date.now());
  persist();
  tick();
});

el.stopBtn.addEventListener('click', () => {
  if (timer.status === 'idle') return;
  stopAlarmAndReset();
});

el.alertBtn.addEventListener('click', () => {
  const view = getTimerView(timer, Date.now());
  if (view.phase === 'warning') {
    timer = dismissWarning(timer, Date.now());
    persist();
    tick();
  } else if (view.phase === 'alarm') {
    stopAlarmAndReset();
  }
});

el.srtMinutes.addEventListener('input', handleSettingsInput);
el.warningMinutes.addEventListener('input', handleSettingsInput);
el.timerMode.addEventListener('change', handleSettingsInput);
for (const input of [el.srtMinutes, el.warningMinutes]) {
  input.addEventListener('change', () => {
    commitSettingsFromInputs();
    persist();
    tick();
  });
}

el.workOrder.addEventListener('input', () => {
  const clean = sanitizeWorkOrder(el.workOrder.value);
  if (el.workOrder.value !== clean) el.workOrder.value = clean;
  workOrder = clean;
  clearFormError();
  persist();
  refreshPreviewLinks(Date.now());
});

el.parentWorkOrder.addEventListener('input', () => {
  const clean = sanitizeWorkOrder(el.parentWorkOrder.value);
  if (el.parentWorkOrder.value !== clean) el.parentWorkOrder.value = clean;
  parentWorkOrder = clean;
  clearFormError();
  persist();
  refreshPreviewLinks(Date.now());
});

el.completeComments.addEventListener('input', () => {
  completeComments = sanitizeComment(el.completeComments.value);
  if (el.completeComments.value !== completeComments) el.completeComments.value = completeComments;
  persist();
  refreshPreviewLinks(Date.now());
});

// Build the href in the tap handler, then let the anchor open its new tab normally.
for (const anchor of el.actions) {
  anchor.addEventListener('click', (event) => {
    const action = anchor.dataset.action;
    if (NEEDS_WORK_ORDER.has(action) && !workOrder) {
      event.preventDefault();
      showFormMessage('Enter a work order number first.', 'error');
      el.workOrder.focus();
      return;
    }
    if (action === 'addPart' && !parentWorkOrder) {
      event.preventDefault();
      showFormMessage('Enter a parent work order number first.', 'error');
      el.parentWorkOrder.focus();
      return;
    }
    try {
      anchor.href = buildLink(action, {
        workOrder,
        parentWorkOrder,
        comments: completeComments,
        now: new Date(),
      });
      showFormMessage('');
    } catch (error) {
      event.preventDefault();
      showFormMessage(error.message, 'error');
    }
  });
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

document.addEventListener('pointerdown', () => audio.unlock(), { passive: true });

hydrateInputs();
refreshPreviewLinks(Date.now());

if (timer.status === 'running') {
  const now = Date.now();
  const view = getTimerView(timer, now);
  if (view.phase === 'running' || view.phase === 'warning' || view.phase === 'warning-dismissed') {
    const remainingMs = view.remainingMs;
    let warningAt = null;
    if (!timer.warningFired && timer.warningSec > 0) {
      const candidate = now + remainingMs - timer.warningSec * 1000;
      if (candidate > now) warningAt = candidate;
    }
    audio.armAlarm(now + remainingMs, warningAt);
  }
}

tick();
setInterval(tick, TICK_MS);
window.addEventListener('focus', tick);
window.addEventListener('pageshow', tick);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) tick();
});

function setupServiceWorker() {
  if (!('serviceWorker' in navigator)) {
    el.offlineStatus.textContent = 'Offline timer: keep this tab open';
    return;
  }
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js')
      .then(() => navigator.serviceWorker.ready)
      .then(() => {
        el.offlineStatus.textContent = 'Offline timer: ready';
      })
      .catch(() => {
        el.offlineStatus.textContent = 'Offline timer: keep this tab open';
      });
  });
}

setupServiceWorker();
