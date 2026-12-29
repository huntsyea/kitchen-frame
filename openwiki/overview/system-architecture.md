---
type: "Reference"
title: "System architecture"
openwiki_generated: true
verified:
  - by: openwiki/0.7.2
    at: 2026-12-29T18:01:38.058Z
sources:
  - id: openwiki-source-164e2da859b5277df81c7d94
    resource: repo://.github/workflows/ci.yml
  - id: openwiki-source-a2371d6362e5db4bc834ad03
    resource: repo://CLAUDE.md
  - id: openwiki-source-e750a1456d0e2124c9a44bd5
    resource: repo://dashboard/scripts/legacy-css.js
  - id: openwiki-source-262fee19998c22821ad4184a
    resource: repo://dashboard/src/App.svelte
  - id: openwiki-source-136e4998beec00d02c60296f
    resource: repo://dashboard/src/lib/api.js
  - id: openwiki-source-81909880e1b8359442697bb1
    resource: repo://dashboard/src/lib/ha.svelte.js
  - id: openwiki-source-3a4039a222339b2ae26827c1
    resource: repo://dashboard/src/lib/state.svelte.js
  - id: openwiki-source-2eadf69dd6a3da7f4e78dd11
    resource: repo://dashboard/src/platform/tv/config.js
  - id: openwiki-source-50c75fb618f4034fd8b64720
    resource: repo://dashboard/src/platform/tv/Connect.svelte
  - id: openwiki-source-1e200d147501eda6f92dad13
    resource: repo://dashboard/src/platform/tv/lifecycle.svelte.js
  - id: openwiki-source-ecaa1558635a0557e07091ed
    resource: repo://dashboard/src/platform/tv/main.js
  - id: openwiki-source-17ad239d545ae4a626b97cb0
    resource: repo://dashboard/src/platform/tv/remote.js
  - id: openwiki-source-e445b2c9ec766aa6a4917d15
    resource: repo://dashboard/vite.config.js
  - id: openwiki-source-a50073baaf6efed4c04ddbde
    resource: repo://dashboard/vite.tv.config.js
  - id: openwiki-source-47e567cb98956edcb53bcbd3
    resource: repo://dashboard/worker/api.test.js
  - id: openwiki-source-761c8b9c5f5e1234a74d94a4
    resource: repo://dashboard/worker/index.js
  - id: openwiki-source-8db6682af62a097684283c37
    resource: repo://dashboard/worker/messages.js
  - id: openwiki-source-272749880eb665924bb98bdd
    resource: repo://dashboard/worker/photos.js
  - id: openwiki-source-fd5601bf85cef5c591f92e95
    resource: repo://dashboard/worker/todoist.js
  - id: openwiki-source-0d4db84e2b7fee7556be759e
    resource: repo://dashboard/wrangler.jsonc
  - id: openwiki-source-28fc9369ef5fcb7aea5d2dcd
    resource: repo://docs/frame.md
  - id: openwiki-source-d704bf92ab046c61656748c7
    resource: repo://kiosk/AndroidManifest.xml
  - id: openwiki-source-b73a7f32e78736cbd3e31ddc
    resource: repo://kiosk/src/com/huntsyea/frame/MainActivity.java
  - id: openwiki-source-3a44815832a872f4778f822b
    resource: repo://SECURITY.md
  - id: openwiki-source-c9b448ffc3cf67e022757775
    resource: repo://tizen/build.mjs
  - id: openwiki-source-7f0b8cb3f8e7dca9d85b78c6
    resource: repo://tizen/DEVICE-CHECKS.md
  - id: openwiki-source-80cb96fea39761ea7e25c13f
    resource: repo://tizen/README.md
  - id: openwiki-source-73ec7d15db653bfe66ca0954
    resource: repo://tizen/tizenbrew.mjs
  - id: openwiki-source-af76bee2b26ba592be1d08d4
    resource: repo://tizen/tools/drive.mjs
generated: { by: "openwiki/0.7.2", at: "2026-12-29T18:01:38.058Z" }
---


# System architecture

The project turns a rooted Android photo frame into a kitchen wall dashboard: clock, weather, the merged family calendar, Todoist tasks and groceries, recipes, music controls, agent messages, and a family photo slideshow when idle. The same dashboard also runs as a Samsung TV app driven with the remote. Both clients are the **same Svelte 5 app** (shared views, state and API client) talking to the **same Cloudflare Worker**; only the shell around the app differs — the Android kiosk WebView on the frame, and `dashboard/src/platform/tv/` plus the `tizen/` package on the TV. The only integration a client talks to directly is Home Assistant on the home LAN.

## The pieces

```mermaid
flowchart LR
  Kiosk["kiosk app com.huntsyea.frame"]
  TvShell["platform/tv layer + tizen/ package"]
  Shared["Shared Svelte app: views, state, api client"]
  Worker["Cloudflare Worker: static assets + /api"]
  HA["Home Assistant on the LAN"]
  Agents["AI agents"]
  Feeds["iCal feeds, Open-Meteo, Todoist, iCloud album, TheMealDB"]
  Room["MessageRoom Durable Object"]
  Kiosk -->|"WebView https"| Shared
  TvShell -->|"packaged file origin https"| Shared
  Shared -->|"DASHBOARD_KEY"| Worker
  Shared -->|"ws on the LAN"| HA
  Agents -->|"AGENT_TOKEN"| Worker
  Worker --> Feeds
  Worker --> Room
```

The two clients of one app: the frame's WebView and the TV's packaged app load the same views and state, and both send `DASHBOARD_KEY` to the same Worker.

## One app, two clients

`dashboard/src/` is the whole app: `App.svelte` holds the tab bar and mounts the active view, `lib/state.svelte.js` owns the feed state and pollers, `lib/api.js` is the Worker client, and `lib/ha.svelte.js` is the Home Assistant socket. The builds differ, the app does not:

| | Android frame | Samsung TV |
| --- | --- | --- |
| Shell | `kiosk/` (HOME launcher, one full-screen WebView) | `dashboard/src/platform/tv/` + `tizen/` package |
| Entry point | `dashboard/src/main.js` mounted into `dashboard/index.html` | `dashboard/src/platform/tv/main.js` mounted into `platform/tv/index.html` |
| Engine | WebView 106 (Android 8.1) | Chromium 76 (Tizen 6) |
| Build | `vite.config.js` → `dashboard/dist/` served by the Worker | `vite.tv.config.js` → `dashboard/dist-tv/` packaged locally |
| Worker address | same origin as the page | `window.FRAME_API`, from `frame-config.js` or the Connect panel |
| Input | touch | remote control (spatial focus in `remote.js`) |
| Device bridge | `window.FrameKiosk` brightness | `tizen` / `webapis` (media keys, exit, screen saver) |
| Updates | reload picks up the next deploy (`no-store` page) | packaged: rebuild and reinstall |

The TV layer attaches to the shared app without touching the Worker or the frame build: `platform/tv/config.js` runs before any app module and sets `window.FRAME_API` to the Worker's https origin (or `null`, which means "no requests at all" and demo data), `lib/api.js` uses that as its base URL, and `main.js` adds `fit()` zoom, polyfills, `tv.css`, the remote and the lifecycle hooks around the same `App.svelte`. Because the packaged app runs from a `file://` origin, the TV does not apply CORS to its requests, so the Worker needed no change at all.

## Parts and where they are documented

| Part | Where | Page |
| --- | --- | --- |
| Kiosk app and device | `kiosk/`, `docs/frame.md` | [Kiosk app and the frame](../device/kiosk-app-and-frame.md) |
| TV runtime layer (remote, scaling, lifecycle, Connect) | `dashboard/src/platform/tv/` | [TV app runtime](../platform/tv/tv-app-runtime-and-remote.md) |
| TV packaging, signing, install, TizenBrew | `tizen/` | [TV packaging and install](../platform/tv/tizen-packaging-signing-and-install.md) |
| Worker entry, auth, caching | `dashboard/worker/index.js` | [Routing, auth and caching](../worker/routing-auth-and-caching.md) |
| Feeds | `dashboard/worker/*.js` | [Calendar](../feeds/calendar.md), [weather](../feeds/weather-and-theme.md), [Todoist](../feeds/todoist-lists.md), [photos](../feeds/photos-and-slideshow.md) |
| Features | | [Agent messages](../features/agent-messages.md), [recipes](../features/recipes.md) |
| Frontend | `dashboard/src/` | [App shell and polling](../frontend/app-shell-state-and-polling.md), [views and design system](../frontend/views-components-and-design-system.md) |
| Home Assistant | `dashboard/src/lib/ha.svelte.js` | [Music and speech](../integrations/home-assistant-music-and-speech.md) |
| Build and deploy | `dashboard/wrangler.jsonc`, `package.json`, `tizen/`, `kiosk/` | [Build, deploy and configuration](../operations/build-deploy-and-configuration.md) |
| Tests | `dashboard/worker/*.test.js`, `tizen/tools/`, `tizen/DEVICE-CHECKS.md` | [Tests and verification](../testing/tests-and-verification.md) |

New here? Start at the [quickstart](../quickstart.md).

## Design principles

**The Worker owns every third-party secret and call.** Calendar links, the Todoist token, the iCloud album link and API quirks stay server-side; both clients only know their own `DASHBOARD_KEY`. Agents get a separate `AGENT_TOKEN` that can post messages and save recipes but cannot read any feed. Home Assistant is the single exception: it lives on the home network, so the app talks to it directly and its credentials stay in client localStorage.

**Work around the devices instead of fighting them.** The deployed frame is a Pastigio FRAME156 (Android 8.1, WebView 106, Rockchip RK3326, ~1 GB RAM, Mali GPU, 1920×1080 shown as 1280×720 CSS px at DPR 1.5, Wi-Fi around 1 Mbit/s, no battery-backed clock). The code also respects the older upstream floor (Android 6, Mali-400, 1280×800 at DPR 1), and since the same views ship to a Tizen 6 TV it must also build for Chromium 76. Because of those limits:

- The UI is a small Svelte 5 bundle with flat CSS, built for Chrome 106 on the frame and Chrome 76 on the TV, laid out at 1280 CSS px, mounting only the visible view.
- Photos are proxied, cached in KV and resized once for the screen; the next slide is decoded ahead of time, and the TV skips any photo over ~3.2 MP.
- The kiosk keeps retrying through the 2008 boot clock, replaces a dead WebView renderer, and the page reloads itself if it fails to start.
- Every feed is polled only while visible, one request at a time, and unchanged data does not re-render; messages are pushed over a WebSocket instead of polled.

`CLAUDE.md` carries the actual numbers and performance rules (including "run `npm run build:tv` after changing `dashboard/src/`"); the full device record and undo commands are in `docs/frame.md`, and the TV gaps and install steps in `tizen/README.md`.

**Keep showing something.** Each feed's last good copy is kept in KV on the Worker and in localStorage on the client. A failing calendar feed falls back to its previous events; the photo list falls back to the last listing. The wall display should never go blank because one upstream blipped; the TV additionally marks stale data "Offline · <time>" and restores the last tab and screen after a restart.

## Runtime variants and trust boundaries

### 1. Android kiosk WebView (`kiosk/`)

`kiosk/src/com/huntsyea/frame/MainActivity.java` builds a full-screen WebView that loads the dashboard URL, keeps the screen on, and registers as the HOME launcher so the frame boots straight into it. Key responsibilities:

- **Boot resilience.** The frame has no battery-backed clock, so power-up starts at 2008 until Wi-Fi time sync and SSL failures happen on first load; the kiosk never bypasses certificates but schedules a 10 s retry and runs a 30 s watchdog that reloads if the page never finishes.
- **Renderer recovery.** If the WebView renderer is killed (the frame has ~1 GB), `onRenderProcessGone` replaces the WebView with a fresh one after a short delay and loads the dashboard again instead of leaving a blank screen or letting the app be killed.
- **URL storage.** The dashboard URL is set once over ADB (`adb shell am start -n com.huntsyea.frame/.MainActivity -d '<url with ?key=>'`) and is persisted in Android shared preferences across reboots.
- **Mixed-content bridge.** `WebSettings.setMixedContentMode(MIXED_CONTENT_ALWAYS_ALLOW)` lets the https page reach plain `http://` Home Assistant on the LAN; the JavaScript bridge `window.FrameKiosk` exposes brightness control and is only meaningful inside this WebView.
- **Escape hatch.** Holding two fingers still for 2 s opens a dialog to reload the dashboard or open Android Settings.
- **Remote debugging.** Chrome remote debugging is enabled only when the activity is launched with `--ez debug true`; normal launches disable it.

### 2. Samsung TV shell (`dashboard/src/platform/tv/` + `tizen/`)

The TV runs the same app inside a local package. The layer supplies what a remote-driven, file-origin page needs:

- **Config before app.** `config.js` seeds localStorage from `window.FRAME_CONFIG` (`frame-config.js` written by the WGT build, or an empty placeholder) and sets `window.FRAME_API`; without a Worker it turns demo mode on. The Connect panel (Red key) lets a key-less install take the Worker address and key on the TV, checks them against `/api/weather`, and stores them on that TV only.
- **Remote and lifecycle.** `remote.js` maps arrows/OK/Back/Play/CH±/colours/digits onto the shared views by moving a visible focus; `lifecycle.svelte.js` saves the open tab and calls `pause()`/`resume()` on `visibilitychange` so a hidden app neither polls nor animates; `tizen.js` registers media keys, exits the app on Back at Home, and asks the TV to keep its screen saver off.
- **Scaling and memory.** `main.js` zooms the 1280×720 layout to fill the TV's 1920×1080 page and caps decoded slideshow photos at ~3.2 MP. There is no brightness bridge: that is an Android kiosk feature.
- **Packaging.** `tizen/build.mjs` wraps `dashboard/dist-tv/` with `frame-config.js`, `config.xml` (access rules and CSP narrowed to the configured Worker when a key is baked in, open when it is a demo build), the icon and W3C widget signatures; `tizen/tizenbrew.mjs` produces a no-key npm module for TizenBrew.

### 3. Svelte app (`dashboard/src/`)

A Svelte 5 runes app (no SvelteKit) built by Vite, with `chrome106` / `chrome61` targets for the frame and a second Chromium 76 build for the TV. It is mounted by `main.js` (frame) or `platform/tv/main.js` (TV) and bootstrapped from localStorage.

- **Authentication.** `src/lib/api.js` stores the key passed as `?key=` in `localStorage` under `frame-key`, then sends it as a bearer token. Image and WebSocket GET requests carry the key in the URL because `<img>` and `WebSocket` cannot send custom headers.
- **State and polling.** `src/lib/state.svelte.js` owns the feed `$state` objects and the pollers. `start()` kicks off the minute-aligned clock, calendar (5 min), weather (15 min), Tasks (1 min), Groceries (1 min only while its tab is open), and photos (5 min only while the clock screen is up). Messages use a WebSocket; a 1 min HTTP fallback runs only while the socket is down. `pause()`/`resume()` are the seam the TV shell uses for backgrounding.
- **Idle and slideshow.** After a configurable idle timeout the app unmounts the dashboard, sets `ui.idle = true`, and renders `Ambient` with a clock, date, weather, next event, now playing and the family photo slideshow. Tapping (or any remote key on the TV) wakes it back to Home.
- **Home Assistant.** `src/lib/ha.svelte.js` connects directly to `ws://<home-assistant>:8123/api/websocket` from the browser; the URL and long-lived token live only in `localStorage` (`frame-ha-url`, `frame-ha-token`). The Music tab only appears when a token is present.
- **Demo mode.** Settings → Demo mode swaps in invented data from `demo.js`, never writes to Todoist, never shows family photos, and suppresses agent messages.

### 4. Cloudflare Worker (`dashboard/worker/`)

One Worker serves both the built app and the API. `wrangler.jsonc` wires:

- `ASSETS` for the Vite-built static files;
- `CALENDAR` KV for calendar, photo list, photo bytes, saved recipes and recipe images;
- `MESSAGES` Durable Object binding to the `MessageRoom` class;
- `IMAGES` for one-time image resizing;
- a `*/10 * * * *` cron to refresh the calendar.

`worker/index.js` routes:

| Route | What it does |
| --- | --- |
| `GET /` / `GET /index.html` | Serves the page with `Cache-Control: no-store` so a client never runs a stale build after deploy. Hashed assets are served from `ASSETS` as-is. |
| `GET /api/calendar` | Returns merged iCal feeds from KV; refreshes in the background if stale. |
| `GET /api/weather` | Current + 5-day from Open-Meteo. |
| `GET /api/lists/:list` | Todoist project tasks, sections and collaborators. |
| `POST /api/lists/:list` | Adds one or many items. |
| `POST /api/lists/:list/:id/done` | Completes an item. |
| `GET /api/photos` | Album listing (ids and sizes only, no Apple URLs). |
| `GET /api/photos/:id` | Proxies, resizes and caches a single photo. |
| `GET /api/recipes/explore` | TheMealDB search/random/lookup. |
| `GET /api/recipes` | Saved recipes. |
| `POST /api/recipes` | Saves a recipe (frame key or `AGENT_TOKEN`). |
| `DELETE /api/recipes/:id` | Removes a saved recipe. |
| `GET /api/recipes/:id/image` | Saved recipe photo. |
| `POST /api/messages` | Agents post a message (`AGENT_TOKEN`). |
| `GET /api/messages` | Pending messages. |
| `GET /api/messages/live` | WebSocket pushed on every change. |
| `POST /api/messages/:id/dismiss` | Dismisses a message. |

`authorized()` checks `Authorization: Bearer <DASHBOARD_KEY>` for most routes and allows the key in the query string only for photo, recipe image and WebSocket routes.

### 5. Where the trust boundaries fall

- **Worker secrets vs. everyone.** `CALENDAR_URLS`, `TODOIST_TOKEN`, `ALBUM_URL` and the weather coordinates never leave the Worker. Neither client — frame WebView or TV package — ever holds them.
- **`DASHBOARD_KEY` holders.** Whoever knows the key can read the calendar, lists and photos and add items. It reaches clients in three ways: the frame's `?key=` URL (remembered in localStorage), `tizen/.tv.vars` → `frame-config.js` inside a keyed `.wgt` (so that package is as private as the key and stays gitignored in `tizen/dist/`), or typed on the TV in the Connect panel. A `--demo` build and a TizenBrew module carry no key at all.
- **`AGENT_TOKEN` vs. the frame key.** The agent token opens exactly two routes — `POST /api/messages` and `POST /api/recipes` — and can read nothing; the frame key can read everything but is not the agent credential.
- **Home Assistant on the LAN.** The only direct client-to-service link. Its URL and token live in client storage (frame: pushed over ADB from `dashboard/.frame.vars`; TV: only if `HA_URL`/`HA_TOKEN` were given to the TV build), and the client connects over `ws://`. A rooted frame can read anything on it, so the HA user should be non-admin.
- **Packaged TV app.** The `.wgt` carries its own CSP and `<access>` origins; the author signing key in `tizen/.signing/` is private and its loss blocks upgrades, so it must be backed up.

## Data flow at a glance

1. The frame loads `https://<subdomain>.workers.dev/?key=<DASHBOARD_KEY>`; the Worker serves the page `no-store` and the hashed assets from the asset store. The TV instead opens its local `index.html`, where `frame-config.js` or the Connect panel has provided the Worker origin and key.
2. The app boots from localStorage, then `start()` begins the pollers and opens the message WebSocket; `connectHA()` connects to Home Assistant if a token is configured.
3. The cron refreshes the calendar into KV every 10 minutes, writing only when events/errors changed or hourly as a heartbeat. Other feeds are fetched on request and cached at the edge or in KV.
4. Taps (or remote OK presses) write back through the Worker (complete/add Todoist items, save/remove recipes, dismiss messages) or straight to Home Assistant (music controls).
5. After the idle timeout the app unmounts the dashboard and shows the clock screen and slideshow; agent messages overlay everything. On the TV a hidden app pauses instead and catches up on return.
6. Deploying the Worker updates the frame on its next reload; the TV must be rebuilt and reinstalled.

## Where secrets live

| Secret | Location | Reaches client? |
| --- | --- | --- |
| `DASHBOARD_KEY` | Worker secret; frame localStorage via `?key=`; `frame-config.js` inside a keyed `.wgt`; or typed on the TV (Connect panel) | yes, as bearer token or query key |
| `AGENT_TOKEN` | Worker secret only | no |
| `CALENDAR_URLS` | Worker secret | no |
| `TODOIST_TOKEN` | Worker secret | no |
| `ALBUM_URL` | Worker secret | no |
| `WEATHER_LAT`, `WEATHER_LON`, `DISPLAY_TZ` | Worker vars/secrets | no |
| `TODOIST_GROCERY_PROJECT`, `TODOIST_TODO_PROJECT` | Worker vars in `wrangler.jsonc` | no |
| Home Assistant URL + token | frame localStorage (`frame-ha-url`, `frame-ha-token`), pushed over ADB | yes |
| `HA_URL`, `HA_TOKEN` | optional `tizen/.tv.vars` → `frame-config.js` in the TV package | yes, in that package and its localStorage |
| Tizen author signing key | `tizen/.signing/` (gitignored, owner-only) | no, but must be backed up |

## Extension points

- New feeds usually belong as a Worker module under `dashboard/worker/` plus a poller/state entry in `src/lib/state.svelte.js`. Avoid adding ad-hoc `setInterval` calls; reuse `every()`, `single()` and `changed()`.
- New tabs need a view under `src/views/`, an entry in `App.svelte`'s `TABS` array, and lazy mounting inside the existing `{#if ui.tab === '...'}` block. On the TV, check the remote can focus the new controls and that the tab id is in `lifecycle.svelte.js`'s `TABS` list.
- Shared views and CSS must survive both floors: no `oklch()`, `color-mix()`, nesting, `:has()` or 4/8-digit hex (the frame), and a fallback in `src/platform/tv/` for anything newer than Chromium 76; `scripts/legacy-css.js` already lowers `:where()` and flex `gap`. Run `npm run build:tv` after changing `dashboard/src/`.
- Agent-facing features can reuse the split-token pattern: an `AGENT_TOKEN`-only POST route that writes data, plus the frame key for reads.
- Kiosk-only behaviors (brightness, boot URL, mixed-content allowance) are gated by `window.FrameKiosk`; TV-only behaviors by `tizen`/`webapis` guards in `platform/tv/tizen.js`. Keep graceful degradation for browser dev.

## Tests that matter

`dashboard/worker/api.test.js` exercises the end-to-end flow: auth separation between `DASHBOARD_KEY` and `AGENT_TOKEN`, Todoist list ordering and bulk add, weather shaping, stale-calendar background refresh, iCloud album resolution and image caching, message push via the Durable Object, and recipe save/deduplication/image storage. It is the best place to verify changes that touch routing, auth, caching or any feed integration.

CI also runs `npm run build:tv` next to the frame build and builds the kiosk APK. The TV build is exercised in a desktop Chromium 76 through `tizen/tools/drive.mjs`, and the on-device list and recorded results are in `tizen/DEVICE-CHECKS.md`.
