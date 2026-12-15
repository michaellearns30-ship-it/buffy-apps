# ShopFloor Shell

A small, dark, phone-first shortcut pad and SRT timer for Mike's JB Hunt ShopFloor work on his tablet.

**Live link:** https://michaellearns30-ship-it.github.io/buffy-apps/shopfloor-shell/

- Free. No account. No cost. No secret keys.
- No work login or password is asked for, collected, or stored.
- The work order numbers, the optional Complete comment, and timer settings stay in this browser on this tablet.
- The page cannot press buttons inside ShopFloor. It only opens ShopFloor links in a new tab.

## Open it on the tablet

1. Open Chrome on the Galaxy Tab Active5 and sign in to ShopFloor as usual.
2. Open the live link: https://michaellearns30-ship-it.github.io/buffy-apps/shopfloor-shell/
3. Type the work order number, for example `87837482`. It is remembered for next time.
4. For Add Part, also type the parent WO, for example `88013290`. It is remembered too.
5. Tap an action button. It opens the matching ShopFloor link in a new tab. The link is built at the moment you tap, using the tablet clock in Central time.
6. For the SRT timer: set SRT minutes (default 50) and the warning (default 2 minutes left), then tap **Start**. Keep this tab open when you switch to ShopFloor tabs.
7. At 2 minutes left, the amber warning banner flashes, and one beep and one vibration run. Tap **OK** to dismiss the warning banner; the countdown stays amber and the time-up alarm still comes.
8. At time up, the red banner flashes. The alarm sound loops and vibration repeats until you tap **STOP ALARM**, **Pause**, or **Stop**. **Pause** freezes the timer at 00:00; **Resume** alarms again. **Stop** resets it to a fresh timer.
9. After the first load, the page opens offline to show and run the timer. The ShopFloor buttons still need network and your login.

The timer is our own timer on this tablet's clock. It is **not** ShopFloor's timer.

## What only Mike can test

Only Mike can test the real ShopFloor links while logged in on his tablet:

- Each button opens the real ShopFloor page while his session is logged in, in a new tab.
- ShopFloor accepts the generated `tempKey` / `tempDate` time value in the real system.
- The tablet's real speaker sounds the warning and alarm, and the tablet really vibrates.
- Chrome on the tablet keeps the timer and alarm running while he is on other tabs, and after the tablet sleeps or reloads.
- Real ShopFloor works on the work network and allows the new-tab links from this page.

All tests use fake ShopFloor links. No test knows or stores a ShopFloor login.

## What is checked automatically

Run from this folder:

```sh
npm test                 # Node tests for link strings and timer logic (18 checks)
npm run test:browser     # Chromium tests with a fake clock (5 checks)
```

For the browser tests on a new machine, first run:

```sh
npm install
npx playwright install chromium
```

The Node tests compare the generated links with Mike's real example strings:

- Pause Job, Complete Job, Add Part, Reassign Job, Update Status, Open Work Order, Start Job, Main Page.
- Central time format with single-digit day and hour, for example `Mon Jan 5 2026 8:05:03 GMT-0600 (Central Standard Time)`.
- Central Daylight Time (`GMT-0500`, `Central Daylight Time`).
- Spaces encoded as `%20`, no raw spaces, comments encoded, empty comment handled.
- Timer default warning at 2:00 left, custom warning settings, alarm at 00:00, count-up mode, pause/resume/stop, dismissed warning, reload during running/warning/alarm, bad saved data, clamping, and no ticks while hidden.

The Chromium tests cover:

- Each of the 8 buttons opens a new tab with the expected URL, built at tap time. They use intercepted fake ShopFloor pages.
- A fake clock run of 50 minutes: warning at 02:00 left with one vibration, repeated alarm vibration, reload while running, while warning, and while alarm; STOP ALARM stops it.
- Pause, Resume, Stop, count-up, settings, and missing work order errors.
- A real offline reload: after the first online load, the service worker serves the page; the timer still runs offline.
- Screenshots at 1280 × 800 and 800 × 1280.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Page layout and plain-language notes. No inline scripts or styles. |
| `styles.css` | Dark, high-contrast, large-touch layout. |
| `core.js` | Link building, Central-time format, and pure timer logic. Shared by the page and Node tests. |
| `app.js` | Screen wiring, sound, vibration, saving, link taps, and offline registration. |
| `sw.js` | Service worker that caches the shell for offline timer use. |
| `icon.svg` | Small page icon. |
| `tests/core.test.mjs` | Node tests for links and timer. |
| `tests/browser.test.mjs` | Chromium checks. |
| `tests/serve.mjs` | Small local static server for the tests. |

## Hosting

This folder is plain static files with no build step and no runtime dependencies. It is published by GitHub Pages from the public `buffy-apps` repo:

https://github.com/michaellearns30-ship-it/buffy-apps/tree/main/shopfloor-shell

## Honest limits

- Only Mike's logged-in tablet can prove the real ShopFloor links work.
- The alarm sound is generated in the browser with the Web Audio API; there is no audio file. The test browser cannot prove audible sound or real vibration. Those need a tablet check.
- Chrome blocks sound until the page has a tap. If the page is reloaded during a run or alarm and sound is blocked, tap the page once. The flashing banner and vibration still show the alarm, and STOP ALARM works.
- A web page cannot wake a closed tab or a fully powered-off tablet. Keep the tab open. When it is open, the alarm is scheduled to ring at the wall-clock deadline even on another tab; the screen banner and vibration update when Chrome lets the tab run again.
- Countdown and warning times use the tablet clock. If the tablet clock is changed, the timer follows it.
- The page does not read ShopFloor, change work orders by itself, or store a ShopFloor login.
