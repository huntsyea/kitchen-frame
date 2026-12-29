---
type: operations
title: Build, deploy and configuration
description: How to build, test, deploy, and configure the dashboard and Worker, including secrets, bindings, Cloudflare usage and cost boundaries, and how this wiki is kept up to date.
tags: [deploy, wrangler, vite, cloudflare, configuration, secrets, operations]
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
  - id: openwiki-source-e445b2c9ec766aa6a4917d15
    resource: repo://dashboard/vite.config.js
  - id: openwiki-source-394f238f10df4406a597a196
    resource: repo://dashboard/worker/calendar.js
  - id: openwiki-source-93f607093c26733ac1476b93
    resource: repo://dashboard/worker/images.js
  - id: openwiki-source-761c8b9c5f5e1234a74d94a4
    resource: repo://dashboard/worker/index.js
  - id: openwiki-source-cb5a2109e8a56015671f5cae
    resource: repo://dashboard/worker/weather.js
  - id: openwiki-source-0d4db84e2b7fee7556be759e
    resource: repo://dashboard/wrangler.jsonc
  - id: openwiki-source-23775c3de52f3ab95a13cb8b
    resource: repo://README.md
generated: { by: "openwiki/0.7.2", at: "2026-12-29T16:22:36.755Z" }
verified:
  - by: openwiki/0.7.2
    at: 2026-12-29T16:22:36.755Z
---

# Build, deploy and configuration

Everything deployable lives in `dashboard/`: one Cloudflare Worker that serves the built Svelte app (as static assets) and the `/api` routes. The Android kiosk in `kiosk/` is built and installed separately (see [kiosk](../device/kiosk-app-and-frame.md)).

## Commands (`dashboard/package.json`)

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server with the Worker running locally through `@cloudflare/vite-plugin` (also reachable on the LAN; `*.getbb.app` allowed for remote port sharing). Secrets come from `.dev.vars` (template: `.dev.vars.example`). |
| `npm test` | `node --test worker/*.test.js` (see [tests](../testing/tests-and-verification.md)). |
| `npm run build` | Production build into `dist/`: JS targeted at `chrome106`, CSS at `chrome61` (see [design system](../frontend/views-components-and-design-system.md)). |
| `npm run deploy` | `vite build && wrangler deploy`. Always build before deploying, or the previous bundle ships. |

Open the app once with `?key=<DASHBOARD_KEY>`; the page remembers the key. `?diag` turns on a perf overlay (fps, jank, DOM size, image megapixels, heap).

## Vite build targets (`dashboard/vite.config.js`)

Most cheap Android photo frames top out at WebView 106 (Chromium M106, roughly the last for API 23), so `build.target` is `chrome106`. `cssTarget` is deliberately lower (`chrome61`) because that WebView rejects 4/8-digit hex colours, and a newer CSS target lets the minifier rewrite `rgba()` into that form. The dev server listens on the LAN and allows `*.getbb.app` for remote port sharing.

## Worker configuration (`dashboard/wrangler.jsonc`)

| Setting | Purpose |
| --- | --- |
| `main: worker/index.js` | Entry point; also exports the `MessageRoom` Durable Object class. |
| `assets` (`ASSETS`), `run_worker_first: ["/", "/index.html"]` | Built files are plain assets; the Worker serves the page itself so it can mark it `no-store`. `public/_headers` caches hashed `/assets/*` for a year as immutable. |
| `kv_namespaces` (`CALENDAR`) | One KV namespace for the calendar, album list, photo bytes (`photo:<id>`), saved recipes and recipe images. |
| `durable_objects` (`MESSAGES` → `MessageRoom`) + migration `v1` `new_sqlite_classes` | The hibernating message room (see [agent messages](../features/agent-messages.md)). |
| `triggers.crons: */10 * * * *` | Calendar refresh (see [calendar](../feeds/calendar.md)). |
| `images` (`IMAGES`) | Optional one-time resizing of saved-recipe and slideshow photos. |
| `vars` | `TODOIST_GROCERY_PROJECT` = "Grocery List", `TODOIST_TODO_PROJECT` = "Household". |
| `observability` | Workers logs on. |

## Secrets and environment files

Production secrets are set with `npx wrangler secret put <NAME>` from `dashboard/`; the production values are kept in the gitignored `dashboard/.prod.vars`. Never print or commit them. Local development copies `dashboard/.dev.vars.example` to `dashboard/.dev.vars`.

`dashboard/.dev.vars`, `.prod.vars`, `.frame.vars` and `.ollama.vars` are all gitignored (see `.gitignore`).

| Secret/var | Used for |
| --- | --- |
| `DASHBOARD_KEY` | The frame's key for every API call. Unset = no check (dev only). |
| `AGENT_TOKEN` | Agents posting messages and saving recipes; reads nothing. Optional. |
| `CALENDAR_URLS` | iCal links (Google secret address, iCloud public `webcal://`, holidays). Space/comma/newline separated. |
| `TODOIST_TOKEN` | Todoist API. Optional; without it the lists API returns 503. |
| `ALBUM_URL` | iCloud shared album link with Public Website on. Optional; without it the slideshow gets an empty list. |
| `WEATHER_LAT`, `WEATHER_LON` | Weather location (optional `WEATHER_UNIT`). Optional; weather returns an error object when unset. |
| `DISPLAY_TZ` (optional) | Fallback IANA zone for floating calendar times. |
| `TODOIST_GROCERY_PROJECT`, `TODOIST_TODO_PROJECT` | Todoist project names for groceries and tasks. `wrangler.jsonc` sets them to "Grocery List" / "Household"; `worker/todoist.js` falls back to "Groceries" / "To-do" if the vars are absent. |

Home Assistant credentials are deliberately **not** Worker secrets: they live only in the frame's localStorage, pushed from the gitignored `.frame.vars` (see [Home Assistant](../integrations/home-assistant-music-and-speech.md)).

## Getting a new build onto the frame

Because the page is served `no-store` and assets are content-hashed, the frame runs a new build on its next page load: Settings → Reload (which also forces a calendar refresh), the kiosk's two-finger escape → Reload, or a restart. It does not reload itself after a deploy. Cloudflare can take around 30 s to serve a new version everywhere, so a reload right after deploying may still get the old one. Kiosk changes need a rebuilt APK installed over USB.

## Cloudflare usage and cost boundaries

The account is on Workers Paid. Steady use is roughly 1,500–2,000 Worker requests a day (mostly task and calendar polls; messages are pushed), a few dozen KV writes a day (calendar only on change or hourly, album list at most every 30 minutes, photos and recipes once each), a mostly asleep Durable Object, and one image transformation per newly stored photo — all well inside the plan's included usage.

The Free plan's 10 ms cron CPU limit is why the calendar parser pre-filters feeds. The Worker remains on the Paid plan so the cron has enough headroom for a large calendar and for Durable Object WebSocket hibernation.

### Graceful degradation when optional features are unconfigured

Several features are optional and degrade cleanly if their secret or binding is missing:

- No `ALBUM_URL`: `/api/photos` returns `{ photos: [], error: 'Add ALBUM_URL to show photos' }`.
- No `TODOIST_TOKEN`: list routes return 503 with `error: 'Add TODOIST_TOKEN to connect Todoist'`.
- No `WEATHER_LAT`/`WEATHER_LON`: `/api/weather` returns `{ error: 'Set WEATHER_LAT and WEATHER_LON' }`.
- No `AGENT_TOKEN`: agents cannot post messages or save recipes; the frame still uses `DASHBOARD_KEY` for its own saves.
- No `IMAGES` binding, an image smaller than the threshold, or a failed resize: `worker/images.js` keeps the original bytes instead of transforming them.

## Keeping this wiki current

`AGENTS.md` carries the OpenWiki usage block. `.github/workflows/openwiki-update.yml` runs daily at 08:00 UTC (and on demand), installs OpenWiki 0.7.2 (plus Mermaid and jsdom for diagram validation), and runs `openwiki code --update --print`. Inference uses **Ollama Cloud** through OpenWiki's OpenAI-compatible provider at `https://ollama.com/v1`, authenticated with the `OLLAMA_API_KEY` repository secret; the model comes from the `OPENWIKI_MODEL_ID` repository variable and defaults to `kimi-k2.7-code`. Until `OLLAMA_API_KEY` is set, the workflow skips the remaining steps with a notice rather than failing.

After OpenWiki runs, `.github/scripts/prepare-openwiki-update.sh` is called with the step outcome:

- It removes the transient `openwiki/.run.json` queue file.
- It stages `openwiki/`, `AGENTS.md`, `.github/workflows/openwiki-update.yml`, and `CLAUDE.md` if it exists.
- It reads `openwiki/.last-update.json` status. If the run did not end as a successful `complete` run and the only staged change is `.last-update.json`, it restores everything and reports no changes, preserving the prior wiki and any open update PR.
- A successful no-op (only `.last-update.json` changed with status `complete`) is still publishable.

If there are staged changes, the workflow opens (or updates) a pull request on the `openwiki/update` branch with the title `docs: update OpenWiki`. Because the PR is opened by `GITHUB_TOKEN`, it does not trigger CI; an admin merges it by bypassing the required checks. If the OpenWiki step failed, the workflow still creates or updates the PR when there is durable output, then exits with code 1 so the run is marked failed.

A separate CI job named `openwiki-guards` validates the script with `bash -n .github/scripts/prepare-openwiki-update.sh` and runs `python3 .github/scripts/test-prepare-openwiki-update.py`, which exercises the publication decisions in disposable Git repositories without inference.
