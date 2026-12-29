---
type: "Reference"
title: "Tests and verification"
openwiki_generated: true
verified:
  - by: openwiki/0.7.2
    at: 2026-12-29T18:01:38.058Z
sources:
  - id: openwiki-source-164e2da859b5277df81c7d94
    resource: repo://.github/workflows/ci.yml
  - id: openwiki-source-1749acaa35a5ed1522bc474a
    resource: repo://dashboard/index.html
  - id: openwiki-source-51dca17ef0b6465be67eaf89
    resource: repo://dashboard/package.json
  - id: openwiki-source-514f617424296bf803eef9f3
    resource: repo://dashboard/src/diag.js
  - id: openwiki-source-3a4039a222339b2ae26827c1
    resource: repo://dashboard/src/lib/state.svelte.js
  - id: openwiki-source-74255eeb4097b4c275c2f7c4
    resource: repo://dashboard/src/main.js
  - id: openwiki-source-2eadf69dd6a3da7f4e78dd11
    resource: repo://dashboard/src/platform/tv/config.js
  - id: openwiki-source-ecaa1558635a0557e07091ed
    resource: repo://dashboard/src/platform/tv/main.js
  - id: openwiki-source-47e567cb98956edcb53bcbd3
    resource: repo://dashboard/worker/api.test.js
  - id: openwiki-source-7fc4ec3787abf1e07adb8d8f
    resource: repo://dashboard/worker/calendar.test.js
  - id: openwiki-source-e0922edba974cd178a66bf62
    resource: repo://dashboard/worker/fixtures/google.ics
  - id: openwiki-source-fab37fe2bf7e0b41e1a37929
    resource: repo://dashboard/worker/fixtures/icloud.ics
  - id: openwiki-source-c9b448ffc3cf67e022757775
    resource: repo://tizen/build.mjs
  - id: openwiki-source-7f0b8cb3f8e7dca9d85b78c6
    resource: repo://tizen/DEVICE-CHECKS.md
  - id: openwiki-source-c4d941d1bd4972d17e1b8822
    resource: repo://tizen/install.mjs
  - id: openwiki-source-80cb96fea39761ea7e25c13f
    resource: repo://tizen/README.md
  - id: openwiki-source-af76bee2b26ba592be1d08d4
    resource: repo://tizen/tools/drive.mjs
generated: { by: "openwiki/0.7.2", at: "2026-12-29T18:01:38.058Z" }
---


# Tests and verification

Verification is split into two layers. **Automated**: Node's built-in test runner over the Worker's `worker/*.test.js` suites, the two dashboard builds, the kiosk APK build and the wiki's publication guards — all run in CI. **Manual**: the frame UI is checked in a headless browser at the frame's CSS size with demo mode and the `?diag` overlay, and the TV app is checked in a desktop Chromium 76, over the TV's DevTools port, and finally on the television itself.

Nothing in the repository exercises Svelte components, `kiosk/src/*.java` or `dashboard/src/platform/tv/` automatically; those rely on builds passing plus the manual checks below. The physical frame is a family device that may be in use, so it is kept out of the loop whenever possible (see [Kiosk app and the frame device](../device/kiosk-app-and-frame.md)).

## Running the Worker tests

From `dashboard/`:

```bash
npm test
```

`npm test` runs `node --test worker/*.test.js` (`package.json` scripts). There is no test framework, no Worker runtime and no network: the Worker's `fetch` and `scheduled` handlers are imported directly and called with fake bindings. Everything in `worker/` is written to run under plain Node — for example `calendar.js` is pure functions, and `MessageRoom` only touches Durable Object APIs through its injected `ctx`. To run one suite, pass the file to the runner: `node --test worker/calendar.test.js`.

## `worker/calendar.test.js`

Pure parser tests at a fixed "now" (`2026-10-12T12:00:00Z`, window `now − 1 day` to `now + 14 days`) against two real-shaped fixtures read from disk, `worker/fixtures/google.ics` and `worker/fixtures/icloud.ics`. The fixtures encode the edge cases the calendar pipeline has to get right:

| Fixture | Edge case | What the test checks |
| --- | --- | --- |
| `google.ics` | Weekly recurrence | `RRULE FREQ=WEEKLY;BYDAY=MO,WE` expands correctly. |
| `google.ics` | `EXDATE` | One soccer instance on `2026-10-14` is skipped. |
| `google.ics` | Override (`RECURRENCE-ID`) | The `2026-10-19` soccer instance is moved one hour later with a new title. |
| `google.ics` | Cancelled instance | The `2026-10-21` soccer instance is dropped via `STATUS:CANCELLED`. |
| `google.ics` | Long-running daily rule | A `FREQ=DAILY` event since 1995 expands only inside the 14-day window. |
| `google.ics` | Multi-day all-day event | `DTSTART;VALUE=DATE:20261016` keeps plain dates with an exclusive end. |
| `google.ics` | Prefilter | The ancient one-off "Old event" is dropped before parsing, while `VTIMEZONE` survives. |
| `google.ics` | DST | A daily event at 7 AM keeps wall-clock time across the CDT→CST change. |
| `google.ics` + `icloud.ics` | Shared-invite de-duplication | The same dentist event in both feeds appears once after `merge`. |
| `icloud.ics` | Folded lines | A wrapped `SUMMARY` is reassembled. |
| `icloud.ics` | `TZID` | New York time zones resolve to the right UTC instants. |
| `icloud.ics` | Floating times | An event with no `TZID` or `VALUE=DATE` uses the feed's `X-WR-TIMEZONE`. |
| `icloud.ics` | All-day | Trash pickup keeps plain start/end dates. |
| Synthetic feeds | Fast-forward equivalence | Monthly and yearly `RRULE`s using fast-forward logic produce the same occurrences as a brute-force walk with a huge `COUNT`. |

See [Calendar feed](../feeds/calendar.md) for how `prefilter`, `expand` and `merge` are used by the cron and API.

## `worker/api.test.js`

End-to-end tests call `worker.fetch(new Request(…), env, ctx)` directly (and `worker.scheduled(event, env)` for the cron). The suite sets up a fake environment before each test:

- **Fake Todoist API** installed on `globalThis.fetch`: two pages of projects, tasks with subtasks, due dates, sections and collaborators.
- **In-memory KV objects** per test supporting `get`, `put`, `getWithMetadata` and `delete`.
- **`fakeRoom()`**, which constructs the real `MessageRoom` with a stand-in `ctx` (storage map, alarm log, socket list, no-op auto-response) and wraps it in a fake Durable Object namespace.
- **Per-test `fetch` replacements** for iCal feeds, CloudKit shared-album records, TheMealDB and image hosts.
- **`ctx.waitUntil()`** captured where background work matters, so the stale-calendar refresh can be awaited.

| Area | What the tests protect |
| --- | --- |
| **Auth** | API calls need the dashboard key; static assets do not. The agent token can post messages and save recipes, but cannot read anything. |
| **Todoist** | Project lookup across pagination pages; Todoist order for groceries; subtasks hidden; dated to-dos first with overdue on top; add and complete; unknown list and missing token handling; description `note`. |
| **Weather** | `shape()` keeps only the fields the screen uses. |
| **Calendar** | A stale copy is served immediately and refreshed in the background; holiday-feed events are marked; cron writes KV only on change or hourly. |
| **Photos** | Anonymous album resolution; edited version preferred over master; videos skipped; images proxied and cached; small-JPEG originals used when no medium exists, while large or HEIC originals are rejected. |
| **Messages** | Validation and limits; dismissal; 20-message cap; push to connected sockets on post/dismiss; expiry alarm; `/api/messages/live` needs the key and a WebSocket upgrade. |
| **Recipes** | TheMealDB normalisation and sized thumbnails; saving via agent and frame; image storage; `ref` de-duplication; bulk grocery add with descriptions; vegetarian/vegan exclusion. |

When behaviour changes intentionally, update the test that encodes it (for example the stale-calendar threshold) rather than deleting it.

## What CI runs

`.github/workflows/ci.yml` runs on pull requests, pushes to `main` and `workflow_dispatch`, with read-only `contents` permission and a cancelling `ci-<ref>` concurrency group.

| Job | Steps |
| --- | --- |
| `openwiki-guards` | `bash -n` on `.github/scripts/prepare-openwiki-update.sh` and `python3 .github/scripts/test-prepare-openwiki-update.py` — syntax plus the wiki publication unit tests. |
| `dashboard` (working directory `dashboard/`) | Node 22 with npm cache, `npm ci`, `npm test`, `npm run build` and `npm run build:tv`. |
| `kiosk` | Temurin Java 17, installs `build-tools;34.0.0` and `platforms;android-34`, runs `kiosk/build.sh`, uploads `kiosk/build/frame.apk` as the `frame-apk` artifact for 14 days. |

Two things CI does **not** do: it never builds the TV package (`tizen/build.mjs` is run locally), and it has no test step beyond `npm test` — there are no frontend, kiosk or `platform/tv/` tests to run. The `kiosk` job is a compile-and-sign check only. See [Build, deploy and configuration](../operations/build-deploy-and-configuration.md) for the build settings behind each job.

## What to verify for a given change

The PR template encodes the expected checks; this table maps them onto subsystems.

| Change touches | Automated (CI) | Manual / device |
| --- | --- | --- |
| Worker API, calendar parsing, messages Durable Object | `npm test` — update or add the test that encodes the changed behaviour | None; deploy and spot-check with `curl` if a secret changed |
| Frame frontend (views, state, styles) | `npm test` still passes; `npm run build` must finish with no new warnings | Headless browser at 1280×720, demo mode, light and dark, screenshots attached to the PR; `?diag` when performance is the question |
| `kiosk/` (Java, manifest, build script) | CI `kiosk` job builds `frame.apk`; no tests | Install over ADB on the frame, `adb logcat -s FrameKiosk` |
| `dashboard/src/platform/tv/` or the TV CSS lowering | `npm run build:tv` (build only) | Desktop Chromium 76 through `tizen/tools/drive.mjs`; add device-checklist steps when the change affects keys, background, screen saver or memory |
| `tizen/` packaging, signing, installer | Nothing in CI — run `node tizen/build.mjs` locally | `node tizen/install.mjs` (it verifies against the TV's app registry) and the relevant `tizen/DEVICE-CHECKS.md` steps |
| `.github/scripts/` OpenWiki publication | `openwiki-guards` job | — |

## Verifying frontend changes

The physical frame is a family device that may be in use, so UI changes are checked away from it whenever possible. There is no committed script for the frame-size browser check — it is done by hand, and screenshots are expected on UI pull requests.

### 1. Build and test

Run `npm test`, then `npm run build` to catch Svelte warnings and errors. Deploy if needed (see [Build, deploy and configuration](../operations/build-deploy-and-configuration.md)). After a deploy, wait until the live page references the new hashed bundle before checking.

### 2. Headless browser at the frame size

Open the deployed page (or `npm run preview`) in a headless browser at **1280×720** CSS pixels. `dashboard/index.html` declares `width=1280` with no `initial-scale`, so that viewport is exactly the layout the 1920×1080 FRAME156 shows at 1.5× and a 10" frame shows at 1×. Use `?key=<DASHBOARD_KEY>` so the page can authenticate, and enable demo mode (`frame-demo` in `localStorage`) so the frame never touches real calendars, tasks, photos or messages.

Demo mode is toggled in Settings → Demo mode. It replaces real feeds with invented data from `src/lib/demo.js` and suppresses agent messages, Todoist writes and family photos (see [App shell, state and polling](../frontend/app-shell-state-and-polling.md)).

Screenshot the affected screens in both light and dark themes.

### 3. Performance check with `?diag`

For performance questions, throttle the CPU (for example 8×) and time interactions, or enable the on-screen diagnostics overlay with `?diag`. `?diag=0` turns it off. Any other value turns it on. The flag is written to `localStorage` (`frame-diag`) on the device, so on the frame it stays on across reloads until disabled, and the overlay is only drawn when that stored value is `on`.

The overlay (from `src/diag.js`) appends a fixed-position `<div class="diag">` to `<body>`, refreshed immediately and then every 2 s:

- Engine version, CSS viewport size and device pixel ratio. The version is read from `Chrome/<n>` in the user agent, falling back to Samsung's form (`… 76.0.3809.146/6.0 TV Safari …`), which reports the version without the `Chrome/` prefix.
- Current fps — the number of `requestAnimationFrame` callbacks in the last second — and a cumulative count of long frames, i.e. gaps between consecutive frames over 50 ms.
- Total DOM node count.
- Decoded image count (`complete` with a non-zero `naturalWidth`) and total megapixels.
- Used JS heap in MB, or `?` where `performance.memory` is absent.

`startDiag(extra)` also accepts a function returning extra lines; the frame build passes nothing and the TV app passes `tvChecks()` (see below).

This is the preferred way to understand how the frame itself is performing. The real device is slower than a development machine, so numbers that look fine headless may still need work on-device; use the overlay there rather than guesswork. Note that the long-frame counter accumulates from page load and counts any gap between frames, including the gap added when a hidden page starts painting again.

### 4. Real device only when necessary

Real-device verification should be brief and non-disruptive. Prefer the diagnostics overlay and the automated tests. Avoid scripted taps, reloads or reboots on the actual frame unless its owner agrees (see [Kiosk app and the frame device](../device/kiosk-app-and-frame.md)).

## Verifying the TV app

The TV build (`dashboard/dist-tv/`) targets Chromium 76, which the desktop frame check does not emulate. Verification has three rungs: a desktop Chromium 76, the TV over its DevTools port, and the on-device checklist. Details of the runtime live in [The TV app runtime](../platform/tv/tv-app-runtime-and-remote.md) and [Tizen packaging, signing and install](../platform/tv/tizen-packaging-signing-and-install.md).

### Desktop Chromium 76 and the DevTools driver

```bash
node tizen/tools/drive.mjs <chromium 76 binary> <out dir> [steps.json]   # headless desktop Chromium 76
node tizen/tools/drive.mjs http://127.0.0.1:<port> <out dir> [steps.json] # attach to the TV app
```

- Given a binary path, it launches that Chromium headless with a debugging port on `9300–9800`, emulates 1920×1080 at DPR 1 (so the app's 1.5× zoom applies) and navigates to `dashboard/dist-tv/index.html` — the packaged build, not a dev server. This is not the TV: there are no Tizen APIs, no WRT and no Samsung fonts, but it catches what the old engine refuses (syntax, CSS, missing built-ins).
- Given a URL, it attaches to the app started with `node tizen/install.mjs --debug`, which restarts the app in debug mode, prints the DevTools port and forwards it over SDB. The debug launch is bounded at 30 s because `0 debug` has hung on this firmware; when it does, fall back to `--launch-only` and the on-screen overlay.
- It first prints the engine user agent, `!!window.__booted`, the viewport and the applied zoom, then runs the steps. `steps.json` is an array of `["key", name]`, `["shot", name]`, `["eval", expr]` and `["wait", ms]`. Key names are `Red`, `Left`, `Up`, `Right`, `Down`, `Enter`, `Back`, `Play`, `PlayPause`, `ChUp`, `ChDown` and `1`–`5`, sent as raw key events with the Tizen codes (Back 10009, Play 415, Play-Pause 10252, CH± 427/428, Red 403).
- A `shot` step writes a PNG and prints the focused element's `aria-label` (or the first 40 characters of its text), which is how focus movement is asserted. **On the TV, `shot` steps hang**: `Page.captureScreenshot` does not answer on this firmware, so use `eval` steps and read the overlay instead.
- Page exceptions, `console.error` calls and error-level log entries are collected (log entries whose URL matches `/api/`, `net::ERR_FILE_NOT_FOUND` or `URL scheme must be` are ignored); the script prints `no script errors` or the problems and exits non-zero when any were collected.

### The diagnostics overlay on the TV

The TV app calls `startDiag(tvChecks())`. A packaged app has no URL to carry `?diag`, so the overlay is controlled by the build: `tizen/build.mjs --diag` (or `FRAME_DIAG=1` in `tizen/.tv.vars`) writes `diag` into the generated `frame-config.js`, which `platform/tv/config.js` stores as `frame-diag`. `build.mjs` always writes the key, so a build without `--diag` turns a previously enabled overlay off.

The overlay's first three lines are the frame's. `tvChecks()` then appends the checks that only make sense on the TV:

- `tizen yes/no  webapis yes/no  zoom 1.5  key <code>` — whether the Tizen and Samsung `webapis` globals exist, the zoom actually applied to `<html>`, and the last `keyCode` seen by a capturing `keydown` listener.
- `started HH:MM:SS  back from background N×` — the page's start time and how many times it became visible again after being hidden.
- `probe <host>: probing… | HTTP <status> readable | blocked (<message>)` — only in a build made with `--probe=<https url>`, and only once the fetch settles (no key is sent).

How to read it during a device check: `zoom 1.5` at 1920×1080 means the fit maths ran; `key` shows whether a physical remote key reached the page at all, which separates a remote problem from a focus-handling problem; a `back from background` count still at `0` after a Home round trip, together with a new `started` time, means the app restarted rather than resumed; `webapis no` or a blocked probe points at the CSP or CORS issue the checklist step is asking about.

### On-device checklist

`tizen/DEVICE-CHECKS.md` is both the checklist and the results record for what a desktop Chromium 76 cannot show: physical remote key codes, the background/return behaviour, the screen saver, memory, and the slideshow. Run the steps in a window agreed with whoever else is using the TV.

The prepared instrument is a demo, no-key, diagnostic build with a cross-origin probe:

```bash
node tizen/build.mjs --demo --diag --probe=https://<worker>/api/weather
```

`--demo` keeps the CSP open so the probe is meaningful, `--diag` enables the overlay, and the probe answers the question the whole TV path depends on — whether the TV applies CORS to a packaged app. The documented steps each state what changes on the TV and how to undo it: install the demo build (`install.mjs --demo`), debug-launch and drive keys, try the physical remote, press Home and return, then install the keyed build (`install.mjs --launch`). Nothing there touches Home-key routing, startup settings, other apps or TV settings, and no step needs root.

What a session has to record: the engine and page size (`navigator.userAgent`, `innerWidth × innerHeight`), start (`window.__booted`, no "Couldn't start" text, no console errors, time to first screen), the cross-origin probe result, remote and key-code behaviour, whether a return from Home resumed or restarted, the screen saver, memory, and the slideshow.

### What the recorded runs established

The two 2026-10-18 sessions (both written up in `tizen/DEVICE-CHECKS.md`) settled the big unknowns: Chromium 76.0.3809.146 on Tizen 6.0 with a 1920×1080 page at DPR 1 and zoom 1.5; a request from the packaged app to the Worker came back as a readable 401 without the key, so **no Worker CORS change is needed**; the keyed build installed over the demo build keeping its settings; a cold start reached its first screen in about 1.2 s; the TV's Home overlay left the app alive and visible, and Back closed the overlay before exiting the app at Home.

Still open on the TV: a full background-and-return (another app, then back — resume or restart), the screen saver, long-run slideshow memory, and `--resident` (`multitasking.support=force`, off unless a cold restart proves slow). The screen saver call fails because `webapis.js` is loaded as a plugin `<object>` and the package CSP has `object-src 'none'`; relaxing that is untested. `Page.captureScreenshot` does not answer on the TV, so numbers come from the overlay and `eval` steps.

To record a new session, add a dated results table to `tizen/DEVICE-CHECKS.md` and keep the factual counts — engine, page size and zoom, time to first screen, resume or restart, memory.
