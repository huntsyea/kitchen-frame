# Device checks for the TV app

What still has to be shown on the real TV (UN43TU7000, Tizen 6) before the app is called working
there. Run these in a window agreed with whoever else is using the TV. Each step says what it
changes.

Setup: `SDB=<path to sdb>`. The Samsung workspace's `tools/sdb-4.2.36/data/tools/sdb` works.

Build for the checks: `node tizen/build.mjs --demo --diag --probe=https://<worker>/api/weather`.
This is the no-key build with the diagnostics overlay (bottom left). The overlay shows the engine,
page size, zoom, Tizen/webapis presence, the last key code, returns from the background and the
cross-origin probe. That makes every check below readable on screen, even if the debug launch in
step 2 doesn't work. `0 debug` has hung on this firmware before; `install.mjs` gives it 30 seconds,
then stops and says to use `--launch-only` with the overlay instead.

| # | Step | Changes on the TV | Undo |
| --- | --- | --- | --- |
| 1 | `node tizen/install.mjs --demo` (the no-key build) | Adds one app, `KtchnFrm01.KitchenFrame`; nothing else | `node tizen/install.mjs --uninstall` |
| 2 | `node tizen/install.mjs --debug`, then `node tizen/tools/drive.mjs http://127.0.0.1:<port> <dir> steps.json` | Starts the app on screen (takes over the TV) | Back exits; Home leaves |
| 3 | Physical-path keys: arrows, OK, Back, Play, CH± from the paired remote API (or the remote in hand) | None | |
| 4 | Home key while the app is up, wait 30 s, reopen the app | None | |
| 5 | Keyed build (`.tv.vars`), `node tizen/install.mjs --launch` | Replaces the demo build (same app ID, same author key) | `--uninstall` |

## What to record

1. **Engine:** `navigator.userAgent` and `innerWidth × innerHeight`.
   - Expect Chromium 76 and 1920×1080, which gives zoom 1.5.
   - If the page is 3840 wide or the engine is newer, note it: the zoom adapts, but the CSS fallbacks
     might be unnecessary.
2. **Start:** `window.__booted`, no "Couldn't start" text, no console errors. Time from launch to the
   first screen.
3. **Requests from the packaged app to another origin (the key unknown):**
   `fetch('https://<worker>/api/weather').then(r => r.status, e => e.message)` in the app.
   - A readable `401` means the TV doesn't apply CORS to packaged apps, and the Worker works as is.
   - `Failed to fetch` means it does. The Worker would then need CORS headers for the app's origin
     (a small change to `dashboard/worker/index.js`, deployed only with approval).
4. **Remote:**
   - focus visible from the sofa;
   - arrows predictable on Home, Calendar, Tasks, Recipes and Settings;
   - OK presses; Back steps out and finally exits;
   - Play opens the clock screen, any key wakes it;
   - key codes as expected: Back 10009, Play 415, Play-Pause 10252, CH± 427/428, Red 403.
5. **Background:** after Home and a return, the same tab is showing. Did the app resume (the same
   page, `performance.timing.navigationStart` unchanged) or restart (restored from storage)? Either
   is fine; record which.
6. **Screen saver:** with the app idle on the dashboard for longer than the TV's screen-saver time,
   is it covered? If so, `webapis.appcommon` was blocked or unavailable.
7. **Memory:** the app's RSS with the slideshow running (needs root read access; optional), or
   `performance.memory` from DevTools.
8. **Slideshow:** photos appear, crossfade without stutter, and no photo is skipped as too large
   (once the Worker has resized them all).

## Not to do

No Home-key routing, startup settings, other apps or TV settings are touched by any of this. No
root is needed. `multitasking.support=force` (`--resident`) stays off unless step 5 shows a cold
restart is slow enough to matter. If it's tried, confirm that the installed manifest kept the
metadata and that the TV doesn't kill the paused app for memory.

## Results, 2026-10-18 (first window)

| Check | Result |
| --- | --- |
| Install (keyed build) | Accepted, in the registry |
| Debug launch | Worked (port in about 2 s) |
| Engine and page | Chromium 76.0.3809.146, Tizen 6.0, 1920×1080, DPR 1, zoom 1.5 |
| Cross-origin from the packaged app | Readable 401: no CORS restriction; no Worker change needed |
| Data | Weather, tasks, slideshow photos and 81 recipe cards loaded |
| Physical remote | Arrows and OK (13) used by someone at the TV to start the slideshow |
| Navigation (DevTools keys) | Wake, tabs, Groceries, Recipes and a recipe page, Back, Play |
| Background and return | Not established: the debug page went away before the Home-key test |
| Screenshots over DevTools | `Page.captureScreenshot` doesn't answer on the TV |

## Results, 2026-10-18 (second window, clean build)

| Check | Result |
| --- | --- |
| Update install over the first build | Accepted; settings kept |
| Cold start | About 1.2 s to DOMContentLoaded; real data; no overlay |
| Home over the app (Home overlay dock) | App alive and visible, same page |
| Back | Closes the overlay first; at the app's Home tab, exits the app |
| Screen saver call | Fails: CSP `object-src 'none'` blocks webapis' plugin object |

Note: diagnostics stay on after a `--diag` build until a build writes `diag: false`. `build.mjs` now
always writes it.
