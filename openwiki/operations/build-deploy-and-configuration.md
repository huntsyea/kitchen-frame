---
type: operations
title: Build, deploy and configuration
description: How the dashboard builds (frame and TV), the Worker deploys, every configuration surface and secret, the kiosk APK and TV package builds, Cloudflare usage and cost boundaries, the CI jobs, and how this wiki is kept up to date.
tags: [deploy, wrangler, vite, cloudflare, configuration, secrets, operations, ci]
sources:
  - id: openwiki-source-23d1f0d32031635db013d5ed
    resource: repo://.github/scripts/prepare-openwiki-update.sh
  - id: openwiki-source-f2292403088287d438035804
    resource: repo://.github/scripts/test-prepare-openwiki-update.py
  - id: openwiki-source-164e2da859b5277df81c7d94
    resource: repo://.github/workflows/ci.yml
  - id: openwiki-source-6d4b4e707b8d60b6ccfa3425
    resource: repo://.github/workflows/openwiki-update.yml
  - id: openwiki-source-ea70eb6c045047448e446296
    resource: repo://.gitignore
  - id: openwiki-source-ef1547a00ac663dc346d3ac5
    resource: repo://dashboard/.dev.vars.example
  - id: openwiki-source-51dca17ef0b6465be67eaf89
    resource: repo://dashboard/package.json
  - id: openwiki-source-a735d7910a81a35570838e4c
    resource: repo://dashboard/public/_headers
  - id: openwiki-source-e750a1456d0e2124c9a44bd5
    resource: repo://dashboard/scripts/legacy-css.js
  - id: openwiki-source-e445b2c9ec766aa6a4917d15
    resource: repo://dashboard/vite.config.js
  - id: openwiki-source-a50073baaf6efed4c04ddbde
    resource: repo://dashboard/vite.tv.config.js
  - id: openwiki-source-394f238f10df4406a597a196
    resource: repo://dashboard/worker/calendar.js
  - id: openwiki-source-761c8b9c5f5e1234a74d94a4
    resource: repo://dashboard/worker/index.js
  - id: openwiki-source-cb5a2109e8a56015671f5cae
    resource: repo://dashboard/worker/weather.js
  - id: openwiki-source-0d4db84e2b7fee7556be759e
    resource: repo://dashboard/wrangler.jsonc
  - id: openwiki-source-8db42e3412ccc1d4de62c0f6
    resource: repo://kiosk/build.sh
  - id: openwiki-source-23775c3de52f3ab95a13cb8b
    resource: repo://README.md
  - id: openwiki-source-c9b448ffc3cf67e022757775
    resource: repo://tizen/build.mjs
  - id: openwiki-source-008bdd18057c2cf32c921090
    resource: repo://tizen/tv.vars.example
generated: { by: "openwiki/0.7.2", at: "2026-12-29T18:01:38.058Z" }
verified:
  - by: openwiki/0.7.2
    at: 2026-12-29T18:01:38.058Z
---

# Build, deploy and configuration

Three things are built from this repository: the Cloudflare Worker with its static dashboard bundle (`dashboard/`), the Android kiosk APK (`kiosk/`), and the Samsung TV package (`tizen/`). The Worker is the only deployable server-side piece — the kiosk and the TV app are clients that talk to it (see [kiosk](../device/kiosk-app-and-frame.md) and the [Tizen README](../../tizen/README.md)).

## npm scripts (`dashboard/package.json`)

| Command | What it does |
| --- | --- |
| `npm run dev` | `vite`: dev server for the frame build with the Worker running locally through `@cloudflare/vite-plugin` (`vite.config.js` sets `server.host: true` and allows `*.getbb.app` for remote port sharing). Secrets come from `.dev.vars` (template: `.dev.vars.example`). |
| `npm test` | `node --test worker/*.test.js` (see [tests](../testing/tests-and-verification.md)). |
| `npm run build` | `vite build` — the frame build into `dashboard/dist/` (the asset bundle the Worker serves), JS targeted at `chrome106`, CSS at `chrome61` (see [design system](../frontend/views-components-and-design-system.md)). |
| `npm run build:tv` | `vite build -c vite.tv.config.js` — the same app built for the TV into `dashboard/dist-tv/`, targeting Chromium 76. |
| `npm run preview` | `vite preview` of the frame build. |
| `npm run deploy` | `vite build && wrangler deploy`. Always build before deploying, or the previous bundle ships. |

Open the app once with `?key=<DASHBOARD_KEY>`; the page stores the key in `localStorage` (`frame-key`) and sends it as `Authorization: Bearer` afterwards. `?diag` turns on a perf overlay (fps, jank, DOM size, image megapixels, heap); the flag is remembered on the device and `?diag=0` turns it off.

## The two dashboard builds

**Frame (`dashboard/vite.config.js`).** Svelte plus the Cloudflare plugin, with `build.target: 'chrome106'` and `build.cssTarget: 'chrome61'`. The CSS target is deliberately lower than the JS target because WebView 106 rejects 4/8-digit hex colours and a newer target lets the minifier emit them.

**TV (`dashboard/vite.tv.config.js`).** Root `dashboard/src/platform/tv/`, `base: './'`, output `dashboard/dist-tv/`, both targets `chrome76`, `modulePreload: false`, `assetsInlineLimit: 0` and `cssCodeSplit: false` so there is a single stylesheet for `scripts/legacy-css.js` to rewrite (`:where(.svelte-…)` to a plain class, flex `gap` to sibling margins). The bundle is a single classic deferred script (`format: 'iife'`, `inlineDynamicImports`) written at the end of `<body>`, because older engines refuse module scripts from a packaged app's `file://` origin. The frame build is unaffected. See the [Tizen README](../../tizen/README.md) for the engine limits behind each setting.

## Worker configuration (`dashboard/wrangler.jsonc`)

| Setting | Purpose |
| --- | --- |
| `name: photo-frame-dashboard`, `main: ./worker/index.js` | Entry point; also exports the `MessageRoom` Durable Object class. `compatibility_date` is pinned (`2026-10-01`). |
| `assets` (`ASSETS`), `run_worker_first: ["/", "/index.html"]` | Built files are plain assets; the Worker serves the page itself so it can mark it `no-store`. `public/_headers` caches hashed `/assets/*` for a year as immutable. |
| `kv_namespaces` (`CALENDAR`) | One KV namespace for the calendar, album list, photo bytes (`photo:<id>`), saved recipes and recipe images. The namespace id is committed in `wrangler.jsonc`; it was created on the first deploy (2026-10-12) as `photo-frame-dashboard-calendar`. |
| `durable_objects` (`MESSAGES` → `MessageRoom`) + migration `v1` `new_sqlite_classes` | The hibernating message room (see [agent messages](../features/agent-messages.md)). |
| `triggers.crons: */10 * * * *` | Calendar refresh (see [calendar](../feeds/calendar.md)). |
| `images` (`IMAGES`) | One-time resizing of saved-recipe and slideshow photos. |
| `vars` | `TODOIST_GROCERY_PROJECT` = "Grocery List", `TODOIST_TODO_PROJECT` = "Household". |
| `observability` | Workers logs on. |

## Configuration surfaces

Configuration is spread over four distinct surfaces; only the first two reach Cloudflare.

| Surface | File (gitignored?) | Values |
| --- | --- | --- |
| Worker secrets + vars (production) | set with `npx wrangler secret put <NAME>`; the production values are kept in `dashboard/.prod.vars` (gitignored). Non-secret values can also go in `wrangler.jsonc` `vars`. | `DASHBOARD_KEY`, `AGENT_TOKEN`, `CALENDAR_URLS`, `TODOIST_TOKEN`, `ALBUM_URL`, `WEATHER_LAT`, `WEATHER_LON`, `WEATHER_UNIT` (optional), `DISPLAY_TZ` (optional); vars `TODOIST_GROCERY_PROJECT`, `TODOIST_TODO_PROJECT`. |
| Local development | `dashboard/.dev.vars`, copied from the committed template `dashboard/.dev.vars.example` (the real file is gitignored). | The same Worker secrets/vars, for the local dev server. |
| Frame-local Home Assistant | `dashboard/.frame.vars` (gitignored) — pushed over ADB/DevTools into the frame's `localStorage` as `frame-ha-url` and `frame-ha-token`, never as a Worker secret. | Home Assistant URL and long-lived token. |
| Frame URL key | the URL the kiosk opens (`?key=<DASHBOARD_KEY>`); the page writes it to `localStorage`. | `DASHBOARD_KEY`. |
| Samsung TV package | `tizen/.tv.vars`, copied from `tizen/tv.vars.example` (the real file is gitignored; its values end up inside the signed `.wgt`). | `FRAME_URL`, `FRAME_KEY`, optional `HA_URL`, `HA_TOKEN`, `FRAME_DIAG`, and `TV` for the installer. |

Agent tooling on the developer's machine uses `KITCHEN_FRAME_URL` / `KITCHEN_FRAME_TOKEN` from the shell environment (`~/.zshenv`) — the Worker URL plus the `AGENT_TOKEN`.

`dashboard/.dev.vars.example`, `.prod.vars`, `.frame.vars`, `.ollama.vars`, `kiosk/build/`, `dashboard/dist-tv/`, `tizen/dist/`, `tizen/.signing/` and `tizen/.tv.vars` are all gitignored (see `.gitignore`). Never print or commit any of them.

### Worker secrets and vars

| Secret/var | Used for |
| --- | --- |
| `DASHBOARD_KEY` | The frame's key for every API call (unset = no check, dev only). Also accepted as `?key=` on GET for image and WebSocket routes an `<img>`/socket cannot put in a header. |
| `AGENT_TOKEN` | Agents posting messages and saving recipes; reads nothing. |
| `CALENDAR_URLS` | iCal links (iCloud public `webcal://`, Google secret address/holidays), separated by spaces, commas or newlines. |
| `TODOIST_TOKEN` | Todoist API. |
| `ALBUM_URL` | iCloud shared album link with Public Website on. |
| `WEATHER_LAT`, `WEATHER_LON` | Weather location (optional `WEATHER_UNIT`, default fahrenheit). |
| `DISPLAY_TZ` (optional) | Fallback zone for floating calendar times (default UTC). |
| `TODOIST_GROCERY_PROJECT`, `TODOIST_TODO_PROJECT` | Todoist project names for groceries and tasks (defaults "Groceries" / "To-do"). |

Home Assistant credentials are deliberately **not** Worker secrets: they live only in the frame's localStorage, pushed from the gitignored `.frame.vars` (see [Home Assistant](../integrations/home-assistant-music-and-speech.md)).

### TV vars (`tizen/tv.vars.example`)

`FRAME_URL` (the Worker, https-only, without `?key=`), `FRAME_KEY` (the Worker's `DASHBOARD_KEY`), optional `HA_URL`/`HA_TOKEN` (Music tab and read-aloud; a token made for the TV), optional `FRAME_DIAG=1` (performance overlay), and `TV` (the TV's IP, also accepted as a `TV=…` env var by `tizen/install.mjs`). `tizen/build.mjs` refuses to build without `FRAME_URL` unless `--demo` is passed, and rejects a non-https `FRAME_URL`.

## Deploying the Worker and assets

From `dashboard/`:

```sh
npm run deploy                              # vite build && wrangler deploy
npx wrangler secret put CALENDAR_URLS       # both links, separated by a space
npx wrangler secret put DASHBOARD_KEY       # any long random string
curl -H "Authorization: Bearer <key>" "https://photo-frame-dashboard.<you>.workers.dev/api/calendar?refresh"
```

The first deploy creates the KV namespace, the Durable Object class and the cron trigger; the namespace id then lives in `wrangler.jsonc`, so a fresh account must create its own namespace and paste the id. Point the kiosk at `https://photo-frame-dashboard.<you>.workers.dev/?key=<key>`.

## Getting a new build onto the frame

Because the page is served `no-store` and assets are content-hashed, the frame runs a new build on its next page load: Settings → Reload (which also forces a calendar refresh), the kiosk's two-finger escape → Reload, or a restart. It does not reload itself after a deploy. Cloudflare can take around 30 s to serve a new version everywhere, so a reload right after deploying may still get the old one. Kiosk changes need a rebuilt APK installed over USB; TV changes need a rebuilt `.wgt` reinstalled.

## Cloudflare usage and cost boundaries

The account is on Workers Paid. Steady use is roughly 1,500–2,000 Worker requests a day (mostly task and calendar polls; messages are pushed), a few dozen KV writes a day (calendar only on change or hourly, album list at most every 30 minutes, photos and recipes once each), a mostly asleep Durable Object, and one image transformation per newly stored photo — all well inside the plan's included usage (10 million requests and 1 million KV writes a month).

The Free plan's 10 ms cron CPU limit is why the calendar parser pre-filters feeds (`prefilter` in `worker/calendar.js`). The Worker stays on the Paid plan so the cron has headroom for a large calendar and for Durable Object WebSocket hibernation.

## Kiosk APK build

`kiosk/build.sh` builds `kiosk/build/frame.apk` with the plain Android SDK command-line tools — no Gradle.

- Needs JDK 17, `build-tools;34.0.0` and `platforms;android-34` under `ANDROID_HOME` (the script defaults `ANDROID_HOME` and `JAVA_HOME` to Homebrew paths on macOS) and checks for `aapt2`, `d8`, `zipalign`, `apksigner` and `android.jar` before starting.
- `minSdk 23`, `targetSdk 27`, version 1.4 / code 5 are constants at the top of the script.
- Steps: `aapt2 link` for the resources and manifest, `javac --release 8` for `kiosk/src/*.java`, `d8` to `classes.dex`, `zipalign`, then `apksigner` with the local debug keystore at `~/.android/debug.keystore` (generated on first use).
- Install and point it at the dashboard: `adb install -r kiosk/build/frame.apk`, then `adb shell am start -n com.huntsyea.frame/.MainActivity -d '<url with ?key=>'`.

## Samsung TV (Tizen) build and install

`node tizen/build.mjs` (or `npm run build` in `tizen/`) runs `npm run build:tv` in `dashboard/` and packages `dashboard/dist-tv/` into `tizen/dist/KitchenFrame.wgt`. It reads `tizen/.tv.vars`, writes `frame-config.js` (Worker origin, key, optional Home Assistant origin/token, diag flag) and a generated `config.xml` whose `<access>` and CSP entries are locked to that Worker, TheMealDB and (if set) Home Assistant for a keyed build, or opened to any https/wss host for a keyless one. It signs author-then-distributor and re-verifies both, and writes a `.manifest.json` next to the `.wgt` with per-file hashes. Flags: `--demo` (no Worker or key inside, demo data until one is typed on the TV — `KitchenFrame-demo.wgt`), `--resident` (experimental keep-paused), `--diag`, `--probe=<https url>`. Signing keys, certificate expiry and the install/upgrade path are covered in the [Tizen README](../../tizen/README.md).

`node tizen/install.mjs [--launch] [--demo] [--launch-only] [--debug] [--uninstall]` installs over the TV's developer connection (SDB), verifying each step against the TV's app registry. `TV=<ip>` comes from the environment or `tizen/.tv.vars`.

## Repository automation (`.github/workflows`)

`ci.yml` runs on pull requests, on pushes to `main`, and on `workflow_dispatch`, with read-only `contents` permission and a `ci-<ref>` concurrency group that cancels superseded runs.

| Job | What it runs |
| --- | --- |
| `openwiki-guards` (OpenWiki publication guards) | `bash -n .github/scripts/prepare-openwiki-update.sh` and `python3 .github/scripts/test-prepare-openwiki-update.py` — syntax plus the publication unit tests. |
| `dashboard` (Dashboard tests and build) | Node 22 with npm cache, `npm ci`, `npm test`, `npm run build` and `npm run build:tv`, all in `dashboard/`. |
| `kiosk` (Kiosk APK build) | Temurin Java 17, installs `build-tools;34.0.0` and `platforms;android-34`, runs `kiosk/build.sh`, and uploads `kiosk/build/frame.apk` as the `frame-apk` artifact (14-day retention). |

The TV package is not built in CI. Dependabot (`dependabot.yml`) checks `/dashboard` npm dependencies and GitHub Actions monthly.

## Keeping this wiki current

`AGENTS.md` carries the OpenWiki usage block. `.github/workflows/openwiki-update.yml` runs daily (`0 8 * * *`) and on demand, serialised by a non-cancelling `openwiki-update` concurrency group:

1. If the `OLLAMA_API_KEY` secret is not set, the first step emits a notice and every other step is skipped instead of failing.
2. Otherwise it checks out with full history (so the update can diff against the commit it last documented), installs Node 22 and `openwiki@0.7.2` (plus `mermaid` and `jsdom` for diagram validation), and runs `openwiki code --update --print` with `continue-on-error`. Inference uses **Ollama Cloud** through OpenWiki's OpenAI-compatible provider (`OPENAI_COMPATIBLE_BASE_URL=https://ollama.com/v1`) and a model pinned in the workflow's env as `OPENWIKI_MODEL_ID: "deepseek-v4.1-flash:1214"`.
3. `bash .github/scripts/prepare-openwiki-update.sh <outcome>` deletes the transient `openwiki/.run.json` and stages `openwiki/`, `AGENTS.md`, the workflow itself and (if present) `CLAUDE.md`. It discards an unsuccessful run whose only change is `openwiki/.last-update.json`, keeps interrupted metadata when there is durable output (pages, Claims, manifests), and reports `has-changes`.
4. When there are changes it opens or updates the `docs: update OpenWiki` pull request on the `openwiki/update` branch, then runs `gh workflow run ci.yml --ref openwiki/update`: pull requests opened with `GITHUB_TOKEN` do not trigger `pull_request` events on their own.
5. The job exits non-zero if OpenWiki reported `failure`, after the PR has been created, so partial progress is preserved and the failure is visible.

The wiki's publication guards — that a failed status-only attempt never publishes, and that partial or Claim/manifest-only work keeps its `interrupted` status — are unit-tested by `test-prepare-openwiki-update.py` and run in CI's `openwiki-guards` job.

```mermaid
flowchart TD
  Trigger["schedule 0 8 * * * or workflow_dispatch"] --> Key{"OLLAMA_API_KEY set?"}
  Key -- "no" --> Skip["Notice, all other steps skipped"]
  Key -- "yes" --> Run["openwiki code --update --print (continue-on-error)"]
  Run --> Prepare["prepare-openwiki-update.sh with outcome"]
  Prepare --> Changed{"has-changes?"}
  Changed -- "no" --> FailCheck{"Outcome was failure?"}
  Changed -- "true" --> PR["Create or update PR on openwiki/update"]
  PR --> CI["gh workflow run ci.yml --ref openwiki/update"]
  CI --> FailCheck
  FailCheck -- "yes" --> Exit["exit 1"]
  FailCheck -- "no" --> Done["Done"]
```

OpenWiki update workflow: every step is gated on the API key, and a failed run still publishes whatever it produced before failing the job.
