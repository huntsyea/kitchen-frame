---
type: architecture
title: App shell, state and polling
description: How the Svelte 5 dashboard boots on the frame, manages shared reactive state and settings, polls each feed only while something needs it, handles idle, slideshow and demo mode, and exposes the pause, base-URL and slide-limit seams the TV platform layer relies on.
tags: [svelte, state, polling, localstorage, idle, demo-mode, boot, platform-seams]
sources:
  - id: openwiki-source-1749acaa35a5ed1522bc474a
    resource: repo://dashboard/index.html
  - id: openwiki-source-262fee19998c22821ad4184a
    resource: repo://dashboard/src/App.svelte
  - id: openwiki-source-ca659ddfa04bafbd6bb2161a
    resource: repo://dashboard/src/components/Settings.svelte
  - id: openwiki-source-514f617424296bf803eef9f3
    resource: repo://dashboard/src/diag.js
  - id: openwiki-source-136e4998beec00d02c60296f
    resource: repo://dashboard/src/lib/api.js
  - id: openwiki-source-34e00111e7d20c4cdac2b34c
    resource: repo://dashboard/src/lib/slides.js
  - id: openwiki-source-3a4039a222339b2ae26827c1
    resource: repo://dashboard/src/lib/state.svelte.js
  - id: openwiki-source-74255eeb4097b4c275c2f7c4
    resource: repo://dashboard/src/main.js
  - id: openwiki-source-2eadf69dd6a3da7f4e78dd11
    resource: repo://dashboard/src/platform/tv/config.js
  - id: openwiki-source-1e200d147501eda6f92dad13
    resource: repo://dashboard/src/platform/tv/lifecycle.svelte.js
  - id: openwiki-source-ecaa1558635a0557e07091ed
    resource: repo://dashboard/src/platform/tv/main.js
  - id: openwiki-source-0709ad466b2ea97742fcdea4
    resource: repo://dashboard/src/views/Ambient.svelte
generated: { by: "openwiki/0.7.2", at: "2026-12-29T18:01:38.058Z" }
verified:
  - by: openwiki/0.7.2
    at: 2026-12-29T18:01:38.058Z
---

# App shell, state and polling

The frontend in `dashboard/src/` is a single Svelte 5 app (runes, no SvelteKit) built by Vite and served by the Worker. It is designed to run unattended 24/7 on a slow Android frame: it boots even when offline, heals itself if the bundle fails, polls only what is on screen, and avoids re-rendering when nothing changed. The same source tree is mounted almost unchanged by the TV platform layer (`dashboard/src/platform/tv/`), so the shell itself stays platform-neutral and exposes a few explicit seams instead of branching on the host.

## Boot

- `index.html` lays out at a fixed 1280 CSS px width. The 1920×1080 FRAME156 displays it at 1.5× (1280×720); a 10" frame displays it at 1×. It deliberately omits `initial-scale`, because Android WebView would otherwise pin the scale and lay out at the full panel width. It shows a "Starting…" placeholder, prints any script error or unhandled rejection on screen so the frame can be diagnosed without a cable, and reloads the page after 10 s unless the app has set `window.__booted` or has failed visibly (`window.__failed`).
- `src/main.js` clears the placeholder, mounts `App`, starts the optional on-screen performance overlay (`src/diag.js`), and sets `window.__booted`.
- The diag overlay is toggled with `?diag` (on) or `?diag=0` (off) and remembered in localStorage under `frame-diag`. Once on it shows engine version, viewport/dpr, fps with long-frame counts (>50 ms), DOM node count, decoded image count and megapixels, JS heap, and refreshes every 2 s. `startDiag(extra)` accepts an optional function returning extra lines; the TV entry uses it for Tizen/`webapis` probes, last remote key code and background-resume count.
- `src/lib/api.js` resolves the Worker base URL once at module load: `window.FRAME_API` if the platform entry defined it, `''` (same origin) otherwise, and `null` when the platform has no Worker yet. With `null`, `api()` throws `Not connected`, `socketUrl()` throws too, and `withKey()` produces bare paths — so the packaged TV app can run with no network at all (the TV shell is described in `tizen/README.md`). The frame key is taken from `?key=...` on first open and stored in `localStorage` under `frame-key`; every API call sends it as `Authorization: Bearer`, and `withKey()` appends it to image URLs (and `socketUrl()` to WebSocket URLs) because `<img>` and `WebSocket` cannot send headers.

The kiosk app adds its own retry and watchdog around the page load (see [kiosk](../device/kiosk-app-and-frame.md)).

## Layout (`src/App.svelte`)

- A top bar with a segmented tab control starting at the left edge: Home, Calendar, Groceries, Tasks, Recipes, and Music only when the frame has a Home Assistant URL and token.
- On the right: the current time (except on Home), weather icon and temperature, a play button that starts the slideshow immediately, and the Settings gear.
- Only the active view is mounted in `<main>`, and no dashboard view exists in the DOM while the clock screen is up. Hidden screens therefore do no per-minute work and keep memory small.
- Overlays are layered above the view in this order: Settings (hidden while idle), the idle `Ambient` clock screen, and agent messages over everything (held back in demo mode).

On mount `App.svelte` calls `start()` to begin pollers and idle handling and `connectHA()` for Home Assistant, and arms a 15 s timer (`warm`) after which background photo preloading may begin. Two effects keep the shell honest: one calls `noteAlbum(photos.items)` on every album change and, once warm and when not in demo mode and `photosVisible()`, calls `prepare()`; the other calls `loadList()` whenever `ui.tab` is `groceries` or `todo`, so a list is fresh when its tab opens even though Groceries is not polled while closed.

## Shared state (`src/lib/state.svelte.js`)

`ui` is the global UI `$state` object: transient flags `tab`, `idle`, `theme`, `settingsOpen` and `hidden`, plus the persisted settings (`themePref`, `idleMinutes`, `nightPhotos`, `demo`, `clockColor`, `announceOn`). Each setting is stored under a `frame-*` key in `localStorage` and read once at module load through a guarded `pref()` helper. `setSetting(key, value)` is the single place a setting changes and persists, so theme changes (which re-run `applyTheme()`), idle re-arming, read-aloud target changes and demo-mode transitions all happen there.

Feed state objects are also `$state` and each is seeded at boot from the last good copy in localStorage via `cached()`, so the frame shows data while offline:

| State object | Seeded from | Notes |
| --- | --- | --- |
| `calendar` | `frame-calendar` | demo mode seeds `demoCalendar(new Date())` |
| `weather` | `frame-weather` | carries `error` for display |
| `photos` | `frame-photos` | demo mode seeds `[]` |
| `recipes` | `frame-recipes` | `saved` list |
| `lists.groceries`, `lists.todo` | `frame-groceries[-meta]`, `frame-todo[-meta]` | `-meta` holds sections, people and project |
| `messages` | never seeded | always empty at boot, filled by socket or poll |
| `clock` | never seeded | `now: new Date()`, updated by the minute tick |

Demo mode swaps in invented data from `src/lib/demo.js` for `calendar`, `lists` and `photos`, and no demo data is ever written to the real feed caches.

### Polling contract: `every()`, `single()`, `changed()`, `remember()`, `forget()`

| Mechanism | Where | What it does |
| --- | --- | --- |
| `every(ms, fn, when)` | `state.svelte.js` | Runs `fn` now (if `when()` allows) and then every `ms`, where `ms` may be a number or a function returning a varying gap. The next run is scheduled only after the previous one finishes, so slow requests never stack up. Every run is skipped while `ui.hidden` is set or `when()` is false, which is how a backgrounded platform shell, hidden tabs and the clock screen stop their feeds. |
| `single(key, fn)` | `state.svelte.js` | Guarantees one in-flight request per feed (`calendar`, `weather`, `photos`, `messages`, `recipes`, `list:<name>`). A scheduled poll, a manual refresh and a tab-open load all share the same promise, so a slow request is never duplicated. |
| `changed(key, value)` | `api.js` | Compares the new JSON with the last copy (seeded from localStorage at first call) and returns `false` when unchanged. Unchanged polls skip both the state assignment and the localStorage write, so nothing re-renders and no flash storage is wasted. |
| `remember(key, value)` | `api.js` | Records a local edit (for example after completing a grocery item) so the next comparison treats the optimistic state as the new baseline. |
| `forget(...keys)` | `api.js` | Invalidates the stored baseline for those keys, forcing the next `changed()` to report a difference. Used when demo data must be replaced by real data. |

```mermaid
sequenceDiagram
    participant Every as every() timer
    participant State as state.svelte.js
    participant Api as lib/api.js
    participant Worker as Worker API
    Every->>State: run when not ui.hidden and condition true
    State->>State: single(key, fn) reuses any in-flight promise
    State->>Api: api(path)
    Api->>Worker: fetch with Bearer key
    Worker-->>Api: JSON
    Api-->>State: parsed body
    State->>Api: changed(key, value)
    alt different from stored copy
        Api-->>State: true
        State->>State: assign state, triggering a render
        Api->>Api: write the frame cache key to localStorage
    else identical
        Api-->>State: false
        State->>State: skip assignment, no re-render
    end
    State->>Every: schedule next run after this one finishes
```

One polling cycle: a guarded, deduplicated fetch whose result only reaches the screen and localStorage when it differs from the previous copy.

### What polls, and when

| Feed | Interval | Only while |
| --- | --- | --- |
| Clock + theme | every minute, aligned to the minute boundary | always — a plain timeout loop, not routed through `every()`, so it keeps ticking while `ui.hidden` is set |
| Calendar | 5 min | always, subject to `ui.hidden` |
| Weather | 15 min | always, subject to `ui.hidden` |
| Tasks (`todo`) | 1 min | dashboard is showing and not idle (`!ui.idle`) |
| Groceries | 1 min | Groceries tab is open and not idle |
| Photos list | 5 min | clock screen is up and photos would be visible, plus one load at start |
| Messages | pushed over WebSocket; 1 min HTTP fallback | HTTP fallback only while the socket is down |
| Recipes | no poller | loaded on demand by the Recipes/Saved views |

The clock tick is its own self-rescheduling timeout (`MIN - (Date.now() % MIN) + 50`) that refreshes `clock.now` and re-runs `applyTheme()`; it is not routed through `every()`, so it keeps running while the app is merely hidden (the TV shell's `pause()` does not stop it; `resume()` refreshes the clock explicitly anyway). The message socket opens a `WebSocket` to `socketUrl('/api/messages/live')`, pings every 30 s to keep the connection alive through routers, reconnects with exponential backoff capped at 60 s, and reloads messages over HTTP once on close to catch anything sent while the socket was closing. Messages dismissed on this frame are held in an in-memory set so a slightly stale server copy cannot bring them back.

Saved recipes are loaded when the Recipes tab or Saved opens; details are on each feed's page:
[calendar](../feeds/calendar.md), [weather](../feeds/weather-and-theme.md),
[Todoist](../feeds/todoist-lists.md), [photos](../feeds/photos-and-slideshow.md),
[messages](../features/agent-messages.md), [recipes](../features/recipes.md).

## Idle and the clock screen

Idle is driven by `pointerdown` and `keydown` listeners (a remote control counts as a key) that call `rearmIdle()`. If `idleMinutes` is 0 the timer is disabled. Otherwise a single timeout fires after the configured delay, default 5 minutes. When it fires, or when the play button calls `startSlideshow()`:

- `ui.tab` is reset to Home,
- Settings is closed,
- `ui.idle` becomes true,
- `loadPhotos()` is called so the slideshow has current images.

The clock screen is rendered by `Ambient.svelte` while `ui.idle` is true. It shows the time in the chosen `clockColor`, date, weather, the next upcoming event, and any currently playing music. The family photo slideshow runs behind the clock when photos are available, `photosVisible()` is true, no agent message is covering the screen, and the shell is not hidden (`ui.hidden`); when any of those is false the slide layers are cleared and the slide interval stops. At night (`ui.theme === 'dark'`) the text is dimmed and the photos are dimmed even further; if Settings → Photos at night is off, `photosVisible()` returns false at night and the slideshow clears, leaving only the clock text on black.

Photo preloading keeps the slideshow instant on slow Wi-Fi. `App.svelte` starts calling `prepare()` 15 s after boot whenever photos would be visible and the frame is not in demo mode. `Ambient.svelte` advances slides every 30 s via `takeSlide()`, which returns an already-downloaded slide and immediately starts preparing the next one. The preloader is paused when the dashboard is in use because `prepare()` is only triggered by the warm-up effect or the idle screen.

Tapping the clock screen calls `exitIdle()`, which sets `ui.idle = false` and immediately reloads Tasks, since Home shows them.

## Platform seams

Two platform layers exist: the Android kiosk WebView (which runs the page full-screen and never backgrounds it) and the TV app (`dashboard/src/platform/tv/`), built from the same `App.svelte` by `vite.tv.config.js` into a classic script that runs from a packaged `file://` origin. The shell stays platform-neutral: `state.svelte.js`, `api.js` and `slides.js` never import from `platform/`, and every host-specific behaviour enters through one of these seams.

| Seam | Where | What a platform layer does with it |
| --- | --- | --- |
| `pause()` / `resume()` | `state.svelte.js` | `pause()` sets `ui.hidden`, clears the idle timer and closes the message socket (nulling the handle so the reconnect loop stops); the idle clock screen cannot be armed and `Ambient` hides photos, releasing their images. `resume()` clears `ui.hidden`, refreshes the clock and theme, reopens the socket, immediately reloads messages, calendar, the current list (groceries or todo) and — when idle — photos, then re-arms idle. Both are idempotent. The TV calls them from a `visibilitychange` listener in `platform/tv/lifecycle.svelte.js`; the kiosk never does. |
| `window.FRAME_API` | read by `api.js` | Points the app at a Worker cross-origin (or `null` for no requests). The TV's `platform/tv/config.js` sets it from `frame-config.js` / a stored `frame-tv-api` before any app module loads. |
| `limits.maxPixels` | `slides.js` | Decoded-size budget per photo. The frame keeps `Infinity`; the TV sets `3.2e6` so an older full-size original is skipped rather than decoded into its limited memory. |
| `startDiag(extra)` | `diag.js` | Lets a platform append its own lines to the `?diag` overlay. |
| `window.FrameKiosk` | `components/Settings.svelte` | Brightness is only offered inside the kiosk app; the control is hidden when the bridge is absent. |
| `ui.tab` / `ui.idle` / `startSlideshow()` / `exitIdle()` | `state.svelte.js` | The TV's remote handler and tab-restore code drive navigation purely through the shared store. |

Constraints the shell must keep for these to hold: poll only while the thing it feeds is actually visible or needed, allow at most one request per feed at a time, and never re-render or rewrite localStorage when a poll returns the same result.

## Demo mode

Settings → Demo mode swaps in invented data from `src/lib/demo.js`: a realistic calendar relative to today, a Tasks board with sections and assignees, and grocery aisles. Demo mode:

- never shows family photos (`photos.items = []`),
- holds agent messages back (`Message` is not rendered),
- never writes to Todoist (`completeItem`, `addItem`, `addToGroceries` all short-circuit),
- never caches demo data as real feed state.

When demo mode is toggled, `setSetting('demo', …)` clears the demo list caches, calls `forget()` for calendar, photos and both lists and their metadata, and reloads them. This forces real data to redraw even if it happens to match what demo mode had shown. Switching demo off therefore brings back the real calendar, lists and photos from the server; switching it on rebuilds fresh demo data relative to the current day. The TV build turns demo mode on by default when it has no Worker configured, and read-aloud off by default.

## Settings persistence and theme

All settings live in `localStorage` and survive reboots: `frame-theme`, `frame-idle`, `frame-night-photos`, `frame-demo`, `frame-clock-color`, `frame-announce`, plus the feed caches (`frame-calendar`, `frame-weather`, `frame-photos`, `frame-recipes`, `frame-groceries`, `frame-todo` and their `-meta` keys), the frame key (`frame-key`), the diag flag (`frame-diag`) and the announced-message ids (`frame-announced`). The settings sheet (`components/Settings.svelte`) edits them through `setSetting()`, except brightness, which is controlled through the kiosk bridge (`window.FrameKiosk`) and is only available inside the kiosk app.

Theme can be `auto`, `light` or `dark`. In `auto`, `applyTheme()` uses the current day's sunrise and sunset from the weather feed; until weather arrives it falls back to 7 AM / 7 PM. The `?theme=` query parameter overrides the stored preference at module load (writing `frame-theme` and `ui.themePref`) for ADB setup. `applyTheme()` writes `data-theme` on `<html>`, is called every minute with the clock tick, and is re-run whenever new weather data arrives.

## Reload and self-healing

Settings → Reload calls `GET /api/calendar?refresh` to force a fresh calendar fetch from upstream feeds, then reloads the page. The 10 s watchdog in `index.html` does the same if the app fails to boot, so a bad deploy or a crashed bundle recovers automatically.
