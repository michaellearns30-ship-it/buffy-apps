import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildLink,
  createTimerState,
  formatCentralTime,
  formatClock,
  getTimerView,
  pauseTimer,
  restoreTimer,
  serializeTimer,
  startTimer,
  stopTimer,
  advanceTimer,
  dismissWarning,
  applyTimerSettings,
  elapsedAt,
} from '../core.js';

const BASE = 'https://shopfloor.jbhunt.com/shopfloor/';
const WO = '87837482';
const PARENT_WO = '88013290';

// 14:05:13 in Central Standard Time on Tuesday, December 15, 2026.
const REAL_TIME = new Date('2026-12-15T20:05:13Z');
const REAL_KEY = 'Tue%20Dec%2015%202026%2014:05:13%20GMT-0600%20(Central%20Standard%20Time)';

test('Central time matches the real example string', () => {
  assert.equal(
    formatCentralTime(REAL_TIME),
    'Tue Dec 15 2026 14:05:13 GMT-0600 (Central Standard Time)',
  );
});

test('every real link string matches the example patterns', () => {
  const now = REAL_TIME;

  assert.equal(
    buildLink('pause', { workOrder: WO, now }),
    `${BASE}preparePauseWorkOrder.do?overrideHNF=true&workOrderNumber=${WO}&tempKey=${REAL_KEY}`,
  );

  assert.equal(
    buildLink('complete', { workOrder: WO, comments: 'Waiting on parts', now }),
    `${BASE}workorder.do?overrideHNF=true&method=viewStatusToUseForComplete&workOrderNumber=${WO}&completeComments=Waiting%20on%20parts&tempKey=${REAL_KEY}`,
  );

  assert.equal(
    buildLink('addPart', { parentWorkOrder: PARENT_WO, now }),
    `${BASE}workordercreate.do?method=forwardToCreateScreenUsingAddNewJobButton&woNum=${PARENT_WO}&tempDate=${REAL_KEY}`,
  );

  assert.equal(
    buildLink('reassign', { workOrder: WO, now }),
    `${BASE}workorder.do?overrideHNF=true&method=viewJobsForReassign&workOrderNumber=${WO}&tempKey=${REAL_KEY}`,
  );

  assert.equal(
    buildLink('updateStatus', { workOrder: WO, now }),
    `${BASE}workorder.do?overrideHNF=true&method=viewStatusToUseForUpdate&workOrderNumber=${WO}&tempKey=${REAL_KEY}&workOrder.reconciliationVO.invoiceStatus=&itemListSize=0`,
  );

  assert.equal(
    buildLink('openWorkOrder', { workOrder: WO, now }),
    `${BASE}workorder.do?method=forwardDetails&printDetailsFlag=&workOrderNumber=${WO}`,
  );

  assert.equal(buildLink('start', { now }), `${BASE}workorder.do`);
  assert.equal(buildLink('mainPage', { now }), `${BASE}mainpage.do?action=login`);
});

test('single-digit day and hour have no leading zero; minutes and seconds keep two digits', () => {
  // 08:05:03 Central on Monday, January 5, 2026.
  const singleDigit = new Date('2026-01-05T14:05:03Z');
  assert.equal(
    formatCentralTime(singleDigit),
    'Mon Jan 5 2026 8:05:03 GMT-0600 (Central Standard Time)',
  );
  assert.equal(
    buildLink('pause', { workOrder: WO, now: singleDigit }),
    `${BASE}preparePauseWorkOrder.do?overrideHNF=true&workOrderNumber=${WO}&tempKey=Mon%20Jan%205%202026%208:05:03%20GMT-0600%20(Central%20Standard%20Time)`,
  );

  // 00:00:00 Central on Tuesday, December 15, 2026.
  const midnight = new Date('2026-12-15T06:00:00Z');
  assert.equal(
    formatCentralTime(midnight),
    'Tue Dec 15 2026 0:00:00 GMT-0600 (Central Standard Time)',
  );
});

test('Central Daylight Time gets GMT-0500 and the daylight name', () => {
  // 10:09:07 Central Daylight Time on Saturday, July 4, 2026.
  const summer = new Date('2026-07-04T15:09:07Z');
  assert.equal(
    formatCentralTime(summer),
    'Sat Jul 4 2026 10:09:07 GMT-0500 (Central Daylight Time)',
  );
  const link = buildLink('addPart', { parentWorkOrder: PARENT_WO, now: summer });
  assert.ok(link.endsWith('tempDate=Sat%20Jul%204%202026%2010:09:07%20GMT-0500%20(Central%20Daylight%20Time)'));
});

test('links use %20 for spaces and contain no raw spaces', () => {
  const actions = [
    ['pause', { workOrder: WO }],
    ['complete', { workOrder: WO, comments: 'check / part #2' }],
    ['addPart', { parentWorkOrder: PARENT_WO }],
    ['reassign', { workOrder: WO }],
    ['updateStatus', { workOrder: WO }],
  ];
  for (const [action, fields] of actions) {
    const link = buildLink(action, { ...fields, now: REAL_TIME });
    assert.ok(!link.includes(' '), `${action} link has a raw space`);
    assert.ok(link.includes('%20GMT-0600%20(Central%20Standard%20Time)'), `${action} time encoding changed`);
  }
  const complete = buildLink('complete', { workOrder: WO, comments: 'check / part #2', now: REAL_TIME });
  assert.ok(complete.includes('completeComments=check%20%2F%20part%20%232&tempKey='));
  // An empty comment keeps the parameter present and empty.
  const emptyComment = buildLink('complete', { workOrder: WO, now: REAL_TIME });
  assert.ok(emptyComment.includes('&completeComments=&tempKey='));
});

test('missing numbers fail clearly; start and main page need none', () => {
  assert.throws(() => buildLink('pause', { now: REAL_TIME }), /work order number/i);
  assert.throws(() => buildLink('complete', { comments: 'x', now: REAL_TIME }), /work order number/i);
  assert.throws(() => buildLink('reassign', { now: REAL_TIME }), /work order number/i);
  assert.throws(() => buildLink('updateStatus', { now: REAL_TIME }), /work order number/i);
  assert.throws(() => buildLink('openWorkOrder', { now: REAL_TIME }), /work order number/i);
  assert.throws(() => buildLink('addPart', { now: REAL_TIME }), /parent work order number/i);
  assert.equal(typeof buildLink('start'), 'string');
  assert.equal(typeof buildLink('mainPage'), 'string');
  assert.throws(() => buildLink('unknown', { now: REAL_TIME }), /unknown/i);
});

// ---------------------------------------------------------------------------
// Timer with a fast clock
// ---------------------------------------------------------------------------

const T0 = new Date('2026-12-15T20:00:00Z').getTime();
const MIN = 60 * 1000;

test('countdown runs from 50:00, warns at 2:00 left, and alarms at 00:00', () => {
  let state = createTimerState();
  assert.equal(state.warningSec, 2 * 60);
  let view = getTimerView(state, T0);
  assert.equal(view.phase, 'idle');
  assert.equal(view.displaySec, 50 * 60);
  assert.equal(formatClock(view.displaySec), '50:00');

  state = startTimer(state, T0);
  view = getTimerView(state, T0);
  assert.equal(view.phase, 'running');
  assert.equal(formatClock(view.displaySec), '50:00');

  // One second short of the warning window: still normal running.
  state = advanceTimer(state, T0 + 48 * MIN - 1000);
  view = getTimerView(state, T0 + 48 * MIN - 1000);
  assert.equal(view.phase, 'running');
  assert.equal(view.displaySec, 2 * 60 + 1);
  assert.equal(state.warningFired, false);

  // Exactly 48 minutes elapsed: 2:00 left, warning starts.
  state = advanceTimer(state, T0 + 48 * MIN);
  view = getTimerView(state, T0 + 48 * MIN);
  assert.equal(view.phase, 'warning');
  assert.equal(view.remainingSec, 2 * 60);
  assert.equal(formatClock(view.displaySec), '02:00');
  assert.equal(state.warningFired, true);

  // Still in the warning window one second before time is up.
  view = getTimerView(state, T0 + 50 * MIN - 1000);
  assert.equal(view.phase, 'warning');
  assert.equal(view.displaySec, 1);

  // Exactly 50 minutes elapsed: alarm.
  state = advanceTimer(state, T0 + 50 * MIN);
  view = getTimerView(state, T0 + 50 * MIN);
  assert.equal(state.status, 'alarm');
  assert.equal(view.phase, 'alarm');
  assert.equal(view.remainingMs, 0);
  assert.equal(formatClock(view.displaySec), '00:00');
  assert.equal(view.progress, 1);

  // Stop resets everything to a fresh 50:00.
  state = stopTimer(state);
  view = getTimerView(state, T0 + 50 * MIN);
  assert.equal(state.status, 'idle');
  assert.equal(view.phase, 'idle');
  assert.equal(formatClock(view.displaySec), '50:00');
  assert.equal(state.warningFired, false);
});

test('pause holds the remaining time; start resumes from there', () => {
  let state = startTimer(createTimerState({ srtMinutes: 10, warningMinutes: 2 }), T0);
  state = pauseTimer(state, T0 + 4 * MIN);
  let view = getTimerView(state, T0 + 9 * MIN);
  assert.equal(state.status, 'paused');
  assert.equal(view.phase, 'paused');
  assert.equal(formatClock(view.displaySec), '06:00');
  assert.equal(view.remainingMs, 6 * MIN);

  state = startTimer(state, T0 + 9 * MIN);
  view = getTimerView(state, T0 + 14 * MIN);
  assert.equal(view.phase, 'warning');
  assert.equal(formatClock(view.displaySec), '01:00');
  state = advanceTimer(state, T0 + 15 * MIN);
  assert.equal(getTimerView(state, T0 + 15 * MIN).phase, 'alarm');
});

test('dismissing the warning hides the banner but the alarm still fires', () => {
  let state = startTimer(createTimerState(), T0);
  state = advanceTimer(state, T0 + 49 * MIN);
  assert.equal(getTimerView(state, T0 + 49 * MIN).phase, 'warning');
  state = dismissWarning(state, T0 + 49 * MIN + 10_000);
  const view = getTimerView(state, T0 + 49 * MIN + 10_000);
  assert.equal(view.phase, 'warning-dismissed');
  assert.equal(formatClock(view.displaySec), '00:50');
  assert.equal(state.warningDismissed, true);

  state = advanceTimer(state, T0 + 50 * MIN);
  assert.equal(getTimerView(state, T0 + 50 * MIN).phase, 'alarm');
});

test('reload restores a running timer, a warning, and an alarm from wall-clock time', () => {
  const started = startTimer(createTimerState(), T0);

  // Reload after 10 minutes: still running, 40:00 left.
  let restored = restoreTimer(serializeTimer(started), T0 + 10 * MIN);
  let view = getTimerView(restored, T0 + 10 * MIN);
  assert.equal(restored.status, 'running');
  assert.equal(view.phase, 'running');
  assert.equal(formatClock(view.displaySec), '40:00');

  // Reload after 49 minutes: warning is still active, 1:00 left.
  restored = restoreTimer(serializeTimer(started), T0 + 49 * MIN);
  view = getTimerView(restored, T0 + 49 * MIN);
  assert.equal(view.phase, 'warning');
  assert.equal(formatClock(view.displaySec), '01:00');
  assert.equal(restored.warningFired, true);

  // Reload after 50 minutes: it comes back in alarm, not stuck at running.
  restored = restoreTimer(serializeTimer(started), T0 + 50 * MIN);
  view = getTimerView(restored, T0 + 50 * MIN);
  assert.equal(restored.status, 'alarm');
  assert.equal(view.phase, 'alarm');
  assert.equal(formatClock(view.displaySec), '00:00');

  // A dismissed warning stays dismissed after reload.
  let warned = advanceTimer(started, T0 + 49 * MIN);
  warned = dismissWarning(warned, T0 + 49 * MIN);
  restored = restoreTimer(serializeTimer(warned), T0 + 49 * MIN + 10_000);
  assert.equal(getTimerView(restored, T0 + 49 * MIN + 10_000).phase, 'warning-dismissed');

  // Reload during a late alarm stays in alarm.
  restored = restoreTimer(serializeTimer(restored), T0 + 70 * MIN);
  assert.equal(restored.status, 'alarm');
  assert.equal(getTimerView(restored, T0 + 70 * MIN).phase, 'alarm');
});

test('reload preserves paused elapsed time', () => {
  let state = startTimer(createTimerState({ srtMinutes: 20, warningMinutes: 3 }), T0);
  state = pauseTimer(state, T0 + 7 * MIN + 30_000);
  const restored = restoreTimer(serializeTimer(state), T0 + 60 * MIN);
  const view = getTimerView(restored, T0 + 60 * MIN);
  assert.equal(restored.status, 'paused');
  assert.equal(view.phase, 'paused');
  assert.equal(formatClock(view.displaySec), '12:30');
});

test('count-up mode counts elapsed time, warns at 5:00 left, and alarms at the SRT limit', () => {
  let state = createTimerState({ srtMinutes: 50, warningMinutes: 5, mode: 'up' });
  assert.equal(formatClock(getTimerView(state, T0).displaySec), '00:00');
  state = startTimer(state, T0);
  assert.equal(formatClock(getTimerView(state, T0 + 10 * MIN).displaySec), '10:00');
  state = advanceTimer(state, T0 + 45 * MIN);
  let view = getTimerView(state, T0 + 45 * MIN);
  assert.equal(view.phase, 'warning');
  assert.equal(formatClock(view.displaySec), '45:00');
  assert.equal(formatClock(view.remainingSec), '05:00');
  state = advanceTimer(state, T0 + 50 * MIN);
  view = getTimerView(state, T0 + 50 * MIN);
  assert.equal(view.phase, 'alarm');
  assert.equal(formatClock(view.displaySec), '50:00');
});

test('settings apply only while idle and bad values are clamped', () => {
  let state = createTimerState();
  state = applyTimerSettings(state, { srtMinutes: 25, warningMinutes: 3, mode: 'up' });
  assert.equal(state.durationSec, 25 * 60);
  assert.equal(state.warningSec, 3 * 60);
  assert.equal(state.mode, 'up');

  const running = startTimer(state, T0);
  const unchanged = applyTimerSettings(running, { srtMinutes: 90, warningMinutes: 10, mode: 'down' });
  assert.strictEqual(unchanged, running);
  assert.equal(unchanged.durationSec, 25 * 60);

  assert.equal(formatClock(createTimerState({ srtMinutes: 0 }).durationSec * 1000 / 1000), '01:00');
  assert.equal(createTimerState({ srtMinutes: 9999 }).durationSec, 480 * 60);
  assert.equal(createTimerState({ warningMinutes: -5 }).warningSec, 0);
  assert.equal(createTimerState({ warningMinutes: 9999 }).warningSec, 120 * 60);
  assert.equal(createTimerState({ srtMinutes: 'abc' }).durationSec, 50 * 60);
  assert.equal(createTimerState({ mode: 'sideways' }).mode, 'down');
});

test('a zero warning setting goes straight from running to alarm', () => {
  let state = startTimer(createTimerState({ srtMinutes: 1, warningMinutes: 0 }), T0);
  state = advanceTimer(state, T0 + 59_000);
  assert.equal(getTimerView(state, T0 + 59_000).phase, 'running');
  state = advanceTimer(state, T0 + 60_000);
  assert.equal(getTimerView(state, T0 + 60_000).phase, 'alarm');
});

test('a warning at or above the SRT length starts right away', () => {
  let state = startTimer(createTimerState({ srtMinutes: 2, warningMinutes: 5 }), T0);
  state = advanceTimer(state, T0);
  const view = getTimerView(state, T0);
  assert.equal(view.phase, 'warning');
  assert.equal(state.warningFired, true);
});

test('bad saved data and malformed fields fall back safely', () => {
  assert.equal(restoreTimer('not json').status, 'idle');
  assert.equal(restoreTimer('{}', T0).status, 'idle');
  assert.equal(restoreTimer(null, T0).status, 'idle');
  assert.equal(restoreTimer({ status: 'running', startedAt: 'yesterday', durationSec: 3000 }, T0).status, 'idle');

  const badValues = restoreTimer(
    { status: 'running', startedAt: T0, durationSec: -5, warningSec: 'nope', elapsedBeforeMs: -100, mode: 'weird' },
    T0,
  );
  assert.equal(badValues.status, 'running');
  assert.equal(badValues.durationSec, 60);
  assert.equal(badValues.warningSec, 120);
  assert.equal(badValues.elapsedBeforeMs, 0);
  assert.equal(badValues.mode, 'down');

  const hugeElapsed = restoreTimer(
    { status: 'paused', elapsedBeforeMs: 999_999_999, durationSec: 3000, warningSec: 300 },
    T0,
  );
  assert.equal(hugeElapsed.status, 'paused');
  assert.equal(getTimerView(hugeElapsed, T0).phase, 'paused-timeup');
});

test('fast clock catches up immediately, even if no ticks ran while hidden', () => {
  let state = startTimer(createTimerState(), T0);
  state = advanceTimer(state, T0 + 7 * 60 * 60 * 1000);
  assert.equal(state.status, 'alarm');
  assert.equal(elapsedAt(state, T0 + 7 * 60 * 60 * 1000), 50 * MIN);
  assert.equal(getTimerView(state, T0 + 7 * 60 * 60 * 1000).phase, 'alarm');

  // A clock that moved backwards never gives negative elapsed time.
  const fresh = startTimer(createTimerState(), T0);
  assert.equal(elapsedAt(fresh, T0 - 5 * MIN), 0);
});

test('pause and resume at time-up goes back to alarm; start and stop are safe to repeat', () => {
  let state = startTimer(createTimerState({ srtMinutes: 1, warningMinutes: 1 }), T0);
  state = advanceTimer(state, T0 + 60_000);
  assert.equal(state.status, 'alarm');

  state = pauseTimer(state, T0 + 61_000);
  assert.equal(state.status, 'paused');
  assert.equal(getTimerView(state, T0 + 61_000).phase, 'paused-timeup');

  state = startTimer(state, T0 + 62_000);
  state = advanceTimer(state, T0 + 62_000);
  assert.equal(state.status, 'alarm');

  // Repeating start/stop/pause does not corrupt state.
  state = stopTimer(stopTimer(state));
  assert.equal(state.status, 'idle');
  assert.strictEqual(startTimer(startTimer(createTimerState(), T0), T0).status, 'running');
  const idle = createTimerState();
  assert.strictEqual(pauseTimer(idle, T0), idle);
  assert.strictEqual(stopTimer(idle).status, 'idle');
});
