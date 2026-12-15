// Browser checks in Chromium with a fake clock. Run: npm run test:browser
// These use fake ShopFloor links. Only Mike can test the real links while logged in.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { startServer } from './serve.mjs';

const BASE = 'https://shopfloor.jbhunt.com/shopfloor/';
const WO = '87837482';
const PARENT_WO = '88013290';
const REAL_KEY = 'Tue%20Dec%2015%202026%2014:05:13%20GMT-0600%20(Central%20Standard%20Time)';
const TEST_TIME = new Date('2026-12-15T20:05:13Z');
const T0 = new Date('2026-12-15T20:00:00Z').getTime();
const MIN = 60 * 1000;
const SCREENSHOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../screenshots');
const ALARM_PATTERN = JSON.stringify([500, 180, 500, 180, 700]);
const WARNING_PATTERN = JSON.stringify([220, 100, 220]);

let server;
let browser;

test.before(async () => {
  server = await startServer();
  const executablePath = process.env.CHROMIUM_EXECUTABLE_PATH;
  browser = await chromium.launch({
    headless: true,
    ...(executablePath
      ? {
          executablePath,
          args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
        }
      : {}),
  });
});

test.after(async () => {
  if (browser) await browser.close();
  if (server) await server.close();
});

async function installVibrationSpy(context) {
  await context.addInitScript(() => {
    window.__vibrations = [];
    try {
      Object.defineProperty(navigator, 'vibrate', {
        configurable: true,
        value: (pattern) => {
          window.__vibrations.push(pattern);
          return true;
        },
      });
    } catch {
      // The spy is only for the test.
    }
  });
}

async function vibrateCalls(page) {
  return page.evaluate(() => window.__vibrations.map((item) => JSON.stringify(item)));
}

test('tapping each action opens a new tab with the real link string built at tap time', async () => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    serviceWorkers: 'block',
  });
  try {
    const page = await context.newPage();
    const opened = [];
    await context.route('https://shopfloor.jbhunt.com/**', async (route) => {
      opened.push(route.request().url());
      await route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: '<!doctype html><html lang="en"><title>Fake ShopFloor</title><body>Fake ShopFloor page</body></html>',
      });
    });

    // Install 30 seconds early so page load happens, then pause at 14:05:13 exactly.
    await page.clock.install({ time: new Date(TEST_TIME.getTime() - 30_000) });
    await page.goto(server.url, { waitUntil: 'load' });
    await page.clock.pauseAt(TEST_TIME);

    // With no work order, Pause must not open a tab and must explain why.
    const pageCountBefore = context.pages().length;
    await page.locator('[data-action="pause"]').click();
    assert.equal(context.pages().length, pageCountBefore, 'no tab should open without a work order');
    assert.equal(await page.locator('#formMessage').textContent(), 'Enter a work order number first.');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'workOrder');

    await page.locator('#workOrder').fill(WO);
    await page.locator('#parentWorkOrder').fill(PARENT_WO);
    await page.locator('#completeComments').fill('Waiting on parts');

    const expected = {
      start: `${BASE}workorder.do`,
      pause: `${BASE}preparePauseWorkOrder.do?overrideHNF=true&workOrderNumber=${WO}&tempKey=${REAL_KEY}`,
      complete: `${BASE}workorder.do?overrideHNF=true&method=viewStatusToUseForComplete&workOrderNumber=${WO}&completeComments=Waiting%20on%20parts&tempKey=${REAL_KEY}`,
      reassign: `${BASE}workorder.do?overrideHNF=true&method=viewJobsForReassign&workOrderNumber=${WO}&tempKey=${REAL_KEY}`,
      updateStatus: `${BASE}workorder.do?overrideHNF=true&method=viewStatusToUseForUpdate&workOrderNumber=${WO}&tempKey=${REAL_KEY}&workOrder.reconciliationVO.invoiceStatus=&itemListSize=0`,
      addPart: `${BASE}workordercreate.do?method=forwardToCreateScreenUsingAddNewJobButton&woNum=${PARENT_WO}&tempDate=${REAL_KEY}`,
      openWorkOrder: `${BASE}workorder.do?method=forwardDetails&printDetailsFlag=&workOrderNumber=${WO}`,
      mainPage: `${BASE}mainpage.do?action=login`,
    };

    for (const [action, url] of Object.entries(expected)) {
      const popupPromise = page.waitForEvent('popup');
      await page.locator(`[data-action="${action}"]`).click();
      const popup = await popupPromise;
      await popup.waitForLoadState('domcontentloaded');
      assert.equal(opened.at(-1), url, `${action} opened the wrong URL`);
      assert.equal(popup.url(), url, `${action} popup URL should match`);
      assert.notEqual(popup, page, `${action} must open in a new tab`);
      await popup.close();
    }

    // Tapping again a minute later must build a new tempKey at tap time, not reuse the old one.
    await page.clock.pauseAt(new Date('2026-12-15T20:06:14Z'));
    const popupPromise = page.waitForEvent('popup');
    await page.locator('[data-action="pause"]').click();
    const popup = await popupPromise;
    await popup.waitForLoadState('domcontentloaded');
    assert.equal(
      opened.at(-1),
      `${BASE}preparePauseWorkOrder.do?overrideHNF=true&workOrderNumber=${WO}&tempKey=Tue%20Dec%2015%202026%2014:06:14%20GMT-0600%20(Central%20Standard%20Time)`,
    );
    await popup.close();
  } finally {
    await context.close();
  }
});

test('fast clock: running timer, warning at 2:00 left, alarm repeats, reload keeps state', async () => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    serviceWorkers: 'block',
  });
  await installVibrationSpy(context);
  try {
    const page = await context.newPage();
    await page.clock.install({ time: T0 - 30_000 });
    await page.goto(server.url, { waitUntil: 'load' });
    await page.clock.pauseAt(T0);

    assert.equal(await page.locator('#timerReadout').textContent(), '50:00');
    assert.equal(await page.locator('#timerFace').getAttribute('data-phase'), 'idle');
    assert.equal(await page.locator('#warningMinutes').inputValue(), '2');

    await page.locator('#workOrder').fill(WO);
    await page.locator('#parentWorkOrder').fill(PARENT_WO);

    // Start and let 10 minutes pass.
    await page.locator('#startBtn').click();
    assert.equal(await page.locator('#timerFace').getAttribute('data-phase'), 'running');
    assert.equal(await page.locator('#timerReadout').textContent(), '50:00');
    assert.equal(await page.locator('#startBtn').isDisabled(), true);
    assert.equal(await page.locator('#pauseBtn').isEnabled(), true);
    await page.clock.fastForward(10 * MIN);
    assert.equal(await page.locator('#timerReadout').textContent(), '40:00');

    // Reload while running: work orders, settings, and running timer come back.
    await page.reload({ waitUntil: 'load' });
    assert.equal(await page.locator('#workOrder').inputValue(), WO);
    assert.equal(await page.locator('#parentWorkOrder').inputValue(), PARENT_WO);
    assert.equal(await page.locator('#srtMinutes').inputValue(), '50');
    assert.equal(await page.locator('#warningMinutes').inputValue(), '2');
    assert.equal(await page.locator('#timerFace').getAttribute('data-phase'), 'running');
    assert.equal(await page.locator('#timerReadout').textContent(), '40:00');
    assert.equal(await page.locator('#startBtn').isDisabled(), true);
    assert.equal(await page.locator('#pauseBtn').isEnabled(), true);

    // 38 more minutes: exactly 2:00 left. Warning banner, beep, and vibration run once.
    await page.clock.fastForward(38 * MIN);
    assert.equal(await page.locator('#timerFace').getAttribute('data-phase'), 'warning');
    assert.equal(await page.locator('#timerReadout').textContent(), '02:00');
    assert.equal(await page.locator('#alertBanner').isVisible(), true);
    assert.equal(await page.locator('#alertBanner').getAttribute('data-alert'), 'warning');
    assert.equal(await page.locator('#alertTitle').textContent(), '02:00 left');
    assert.equal(await page.locator('#alertBtn').textContent(), 'OK');
    const warningVibrations = await vibrateCalls(page);
    assert.ok(warningVibrations.includes(WARNING_PATTERN), 'warning should vibrate once');
    assert.equal(warningVibrations.filter((item) => item === WARNING_PATTERN).length, 1);

    // Reload during the warning: banner and 02:00 come back, without a second warning buzz.
    await page.reload({ waitUntil: 'load' });
    assert.equal(await page.locator('#timerFace').getAttribute('data-phase'), 'warning');
    assert.equal(await page.locator('#timerReadout').textContent(), '02:00');
    assert.equal(await page.locator('#alertBanner').isVisible(), true);
    assert.equal(await vibrateCalls(page).then((calls) => calls.includes(WARNING_PATTERN)), false);

    // Acknowledge the warning: banner hides, digits stay amber, alarm still comes.
    await page.locator('#alertBtn').click();
    assert.equal(await page.locator('#alertBanner').isHidden(), true);
    assert.equal(await page.locator('#timerFace').getAttribute('data-phase'), 'warning-dismissed');
    assert.equal(await page.locator('#timerReadout').textContent(), '02:00');

    // 2 more minutes: alarm at 00:00. It must keep buzzing every 2.5 seconds.
    await page.clock.fastForward(2 * MIN);
    assert.equal(await page.locator('#timerFace').getAttribute('data-phase'), 'alarm');
    assert.equal(await page.locator('#timerReadout').textContent(), '00:00');
    assert.equal(await page.locator('#alertBanner').isVisible(), true);
    assert.equal(await page.locator('#alertBanner').getAttribute('data-alert'), 'alarm');
    assert.equal(await page.locator('#alertTitle').textContent(), 'Time is up');
    assert.equal(await page.locator('#alertBtn').textContent(), 'STOP ALARM');
    assert.match(await page.title(), /TIME IS UP/);
    await page.clock.runFor(6000);
    let alarmCalls = (await vibrateCalls(page)).filter((item) => item === ALARM_PATTERN);
    assert.ok(alarmCalls.length >= 3, `alarm should repeat; got ${alarmCalls.length} buzzes`);
    assert.equal(await page.locator('#timerReadout').textContent(), '00:00');
    assert.equal(await page.locator('#alertBanner').isVisible(), true);

    // Reload during alarm: still in alarm, still repeating.
    await page.reload({ waitUntil: 'load' });
    assert.equal(await page.locator('#timerFace').getAttribute('data-phase'), 'alarm');
    assert.equal(await page.locator('#timerReadout').textContent(), '00:00');
    assert.equal(await page.locator('#alertBanner').isVisible(), true);
    assert.equal(await page.locator('#alertBanner').getAttribute('data-alert'), 'alarm');
    await page.clock.runFor(6000);
    alarmCalls = (await vibrateCalls(page)).filter((item) => item === ALARM_PATTERN);
    assert.ok(alarmCalls.length >= 3, `reloaded alarm should keep repeating; got ${alarmCalls.length} buzzes`);

    // STOP ALARM resets everything and the buzzing stops.
    await page.locator('#alertBtn').click();
    assert.equal(await page.locator('#alertBanner').isHidden(), true);
    assert.equal(await page.locator('#timerFace').getAttribute('data-phase'), 'idle');
    assert.equal(await page.locator('#timerReadout').textContent(), '50:00');
    assert.equal(await page.locator('#startBtn').isEnabled(), true);
    assert.equal(await page.locator('#pauseBtn').isDisabled(), true);
    assert.equal(await page.locator('#stopBtn').isDisabled(), true);
    const countAfterStop = (await vibrateCalls(page)).filter((item) => item === ALARM_PATTERN).length;
    await page.clock.runFor(6000);
    const countLater = (await vibrateCalls(page)).filter((item) => item === ALARM_PATTERN).length;
    assert.equal(countLater, countAfterStop, 'alarm must stay stopped');
  } finally {
    await context.close();
  }
});

test('pause, resume, stop, count-up, and settings work from the screen', async () => {
  const context = await browser.newContext({
    viewport: { width: 800, height: 1280 },
    serviceWorkers: 'block',
  });
  try {
    const page = await context.newPage();
    await page.clock.install({ time: T0 - 30_000 });
    await page.goto(server.url, { waitUntil: 'load' });
    await page.clock.pauseAt(T0);

    // Pause holds the clock; Resume continues; Stop resets.
    await page.locator('#startBtn').click();
    await page.clock.fastForward(MIN);
    assert.equal(await page.locator('#timerReadout').textContent(), '49:00');
    await page.locator('#pauseBtn').click();
    assert.equal(await page.locator('#timerFace').getAttribute('data-phase'), 'paused');
    assert.equal(await page.locator('#startBtn').textContent(), 'Resume');
    assert.equal(await page.locator('#startBtn').isEnabled(), true);
    assert.equal(await page.locator('#srtMinutes').isDisabled(), true);
    await page.clock.fastForward(5 * MIN);
    assert.equal(await page.locator('#timerReadout').textContent(), '49:00');
    await page.locator('#startBtn').click();
    await page.clock.fastForward(MIN);
    assert.equal(await page.locator('#timerReadout').textContent(), '48:00');
    await page.locator('#stopBtn').click();
    assert.equal(await page.locator('#timerReadout').textContent(), '50:00');
    assert.equal(await page.locator('#srtMinutes').isEnabled(), true);

    // Change settings while idle, count up, warn at 2:00 left, alarm at the SRT limit.
    await page.locator('#srtMinutes').fill('25');
    await page.locator('#warningMinutes').fill('2');
    await page.locator('#timerMode').selectOption('up');
    assert.equal(await page.locator('#timerReadout').textContent(), '00:00');
    await page.locator('#startBtn').click();
    await page.clock.fastForward(23 * MIN);
    assert.equal(await page.locator('#timerFace').getAttribute('data-phase'), 'warning');
    assert.equal(await page.locator('#timerReadout').textContent(), '23:00');
    assert.equal(await page.locator('#alertTitle').textContent(), '02:00 left');
    await page.clock.fastForward(2 * MIN);
    assert.equal(await page.locator('#timerFace').getAttribute('data-phase'), 'alarm');
    assert.equal(await page.locator('#timerReadout').textContent(), '25:00');
    await page.locator('#stopBtn').click();
    assert.equal(await page.locator('#timerFace').getAttribute('data-phase'), 'idle');
    assert.equal(await page.locator('#timerReadout').textContent(), '00:00');
    assert.equal(await page.locator('#timerMode').inputValue(), 'up');
  } finally {
    await context.close();
  }
});

test('page reloads offline and still runs the timer', async () => {
  const context = await browser.newContext({ viewport: { width: 800, height: 1280 } });
  try {
    const page = await context.newPage();
    await page.goto(server.url, { waitUntil: 'load' });
    await page.waitForFunction(
      () => document.getElementById('offlineStatus')?.textContent === 'Offline timer: ready',
      null,
      { timeout: 10000 },
    );
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 10000 });

    await context.setOffline(true);
    try {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('#startBtn').waitFor({ state: 'visible' });
      assert.equal(await page.title(), 'ShopFloor Shell');
      assert.equal(await page.locator('#timerReadout').textContent(), '50:00');

      // The timer still works with no network.
      await page.locator('#srtMinutes').fill('1');
      await page.locator('#warningMinutes').fill('0');
      await page.locator('#startBtn').click();
      await page.waitForFunction(
        () => document.getElementById('timerReadout')?.textContent === '00:59',
        null,
        { timeout: 4000 },
      );
      assert.equal(await page.locator('#timerFace').getAttribute('data-phase'), 'running');
    } finally {
      await context.setOffline(false);
    }
  } finally {
    await context.close();
  }
});

test('tablet screenshots at 1280x800 landscape and 800x1280 portrait', async () => {
  await mkdir(SCREENSHOT_DIR, { recursive: true });
  const shots = [
    { file: 'tablet-landscape-1280x800.png', width: 1280, height: 800 },
    { file: 'tablet-portrait-800x1280.png', width: 800, height: 1280 },
  ];
  for (const shot of shots) {
    const context = await browser.newContext({
      viewport: { width: shot.width, height: shot.height },
      deviceScaleFactor: 1,
    });
    try {
      const page = await context.newPage();
      await page.clock.install({ time: new Date(TEST_TIME.getTime() - 30_000) });
      await page.goto(server.url, { waitUntil: 'load' });
      await page.clock.pauseAt(TEST_TIME);
      await page.waitForFunction(
        () => document.getElementById('offlineStatus')?.textContent === 'Offline timer: ready',
        null,
        { timeout: 10000 },
      );
      await page.locator('#workOrder').fill(WO);
      await page.locator('#parentWorkOrder').fill(PARENT_WO);
      await page.locator('#startBtn').click();
      await page.clock.fastForward(12 * MIN + 38 * 1000);
      assert.equal(await page.locator('#timerReadout').textContent(), '37:22');
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, shot.file) });
    } finally {
      await context.close();
    }
  }
});
