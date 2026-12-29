---
type: guide
title: Quickstart
description: Entry point to this repository's wiki - what the photo-frame family dashboard is, how to run, test and deploy it, the global change rules, and which page to read for each kind of task.
tags: [quickstart, overview, routing, getting-started]
verified:
  - by: openwiki/0.7.2
    at: 2026-12-29T16:22:36.755Z
sources:
  - id: openwiki-source-ea70eb6c045047448e446296
    resource: repo://.gitignore
  - id: openwiki-source-8037e2358a2c4f9b2c722a11
    resource: repo://AGENTS.md
  - id: openwiki-source-a2371d6362e5db4bc834ad03
    resource: repo://CLAUDE.md
  - id: openwiki-source-f317ee207e1653d2033c81a4
    resource: repo://CONTRIBUTING.md
  - id: openwiki-source-51dca17ef0b6465be67eaf89
    resource: repo://dashboard/package.json
  - id: openwiki-source-0d4db84e2b7fee7556be759e
    resource: repo://dashboard/wrangler.jsonc
  - id: openwiki-source-28fc9369ef5fcb7aea5d2dcd
    resource: repo://docs/frame.md
generated: { by: "openwiki/0.7.2", at: "2026-12-29T16:22:36.755Z" }
---

# Quickstart

**What this is:** a calm family dashboard for a cheap, rooted Android photo frame on the kitchen wall. A Svelte 5 web app in `dashboard/src/` is served by one Cloudflare Worker in `dashboard/worker/`; the frame boots into a tiny Android kiosk app in `kiosk/` that shows it full screen. The Worker merges the family calendar, weather, Todoist lists, an iCloud shared album and TheMealDB recipes, and hosts a Durable Object that pushes agent messages to the frame over a WebSocket. Music, speech and the brightness bridge talk to Home Assistant and the device directly on the LAN.

The project is inspired by Wes Bos's [Taking over Android photo frames](https://youtu.be/ZLycoUMltNI) video and the upstream [wesbos/photo-frame-dashboard](https://github.com/wesbos/photo-frame-dashboard) repo; see [CREDITS.md](../CREDITS.md) and [README.md](../README.md).

## OpenWiki retrieval discipline

Before asking an agent to pull just-in-time context from OpenWiki, read [AGENTS.md](../AGENTS.md). The short version:

- The wiki is **optional** context, not required startup reading.
- Don't enumerate, preload, or search wikis at task start.
- Retrieve only when the task needs unfamiliar architecture or leaves an important uncertainty after reading source.
- Prefer `openwiki_search` for scoped context and `openwiki_read` for complete sections; fall back to this page and its links if the tools are unavailable.
- Treat source code and tests as authoritative. Don't hand-edit generated `openwiki/` pages unless explicitly asked; update source docs and let the scheduled workflow regenerate them.

## Run, test, deploy

```sh
cd dashboard
npm install
npm test            # node --test worker/*.test.js
npm run dev         # Vite dev server + local Worker; reachable on the LAN
open "http://localhost:5173/?diag"   # performance overlay
```

Open the app once with `?key=<DASHBOARD_KEY>`; it remembers the key in `localStorage`. Deploy with `npm run deploy` from `dashboard/`, which builds (`vite build`) then runs `wrangler deploy`. After deploying, tap the frame's Settings → Reload to fetch the new build.

Secrets, bindings, wrangler configuration, plan usage and the OpenWiki update workflow are covered in [build, deploy and configuration](./operations/build-deploy-and-configuration.md).

## Rules that apply to every change

- **Cheap hardware first.** The frame is a Pastigio FRAME156 (Android 8.1, WebView 106, Rockchip RK3326, ~1 GB RAM, Mali GPU). The web app targets `chrome106` and `cssTarget: 'chrome61'`. Do not use `oklch()`, `color-mix()`, CSS nesting, `:has()`, 4/8-digit hex colours, shadows, blurs or filters. Render only the active tab; hidden views must do no work. Measure with `?diag` (fps, jank, DOM count, image megapixels, heap) before and after a change. See [CLAUDE.md](../CLAUDE.md), [app shell, state and polling](./frontend/app-shell-state-and-polling.md), and [views and design system](./frontend/views-components-and-design-system.md).
- **Poll only what's on screen.** Feeds poll only while something visible needs them, one request at a time, and unchanged data must not re-render. Reuse `every()`, `single()` and `changed()` in `dashboard/src/lib/` instead of adding timers or unconditional fetches. See [app shell, state and polling](./frontend/app-shell-state-and-polling.md).
- **Keep secrets off the client.** Production secrets live in `wrangler secret` (or `.dev.vars` locally). The Home Assistant URL and token live only in the frame's `localStorage`, pushed from `dashboard/.frame.vars`; they are not in the deployed site. `.dev.vars`, `.prod.vars`, `.frame.vars` and `.ollama.vars` are gitignored. Never print or commit them.
- **Verify at 1280×720 in demo mode.** Check UI changes in a browser at the frame's CSS viewport, in light and dark, with demo data if possible. Do not rely on operating the family's frame. See [tests and verification](./testing/tests-and-verification.md).

## Where to go for a task

| If you need to… | Read |
| --- | --- |
| Understand the whole system | [System architecture](./overview/system-architecture.md) |
| Add or change an API route, auth or caching | [Worker routing, auth and caching](./worker/routing-auth-and-caching.md) |
| Fix calendar parsing, time zones, recurring events, holidays | [Calendar feed](./feeds/calendar.md) |
| Change weather display or light/dark switching | [Weather and day/night theme](./feeds/weather-and-theme.md) |
| Change Tasks or Groceries (Todoist) | [Todoist lists](./feeds/todoist-lists.md) |
| Change the slideshow, photo caching or idle screen | [Photos and idle slideshow](./feeds/photos-and-slideshow.md) |
| Change agent messages, live push or read-aloud | [Agent messages](./features/agent-messages.md) |
| Change Recipes (Explore, Saved, add to groceries) | [Recipes](./features/recipes.md) |
| Change boot, tabs, polling, idle, settings or demo mode | [App shell, state and polling](./frontend/app-shell-state-and-polling.md) |
| Change a screen's layout, styles, tokens or icons | [Views, components and design system](./frontend/views-components-and-design-system.md) |
| Change music controls, now playing or TTS | [Home Assistant: music and speech](./integrations/home-assistant-music-and-speech.md) |
| Change the Android kiosk or do something on the device | [Kiosk app and the frame device](./device/kiosk-app-and-frame.md) |
| Deploy, configure secrets, or check Cloudflare usage | [Build, deploy and configuration](./operations/build-deploy-and-configuration.md) |
| Add or fix tests, or verify a UI change | [Tests and verification](./testing/tests-and-verification.md) |

Human-facing docs in the repo: `README.md` (setup), `AGENTS.md` (OpenWiki retrieval discipline), `CONTRIBUTING.md` (PR rules and local setup), `SECURITY.md` (reporting security issues), `DESIGN.md` (tokens and components), `PRODUCT.md` (brief), `docs/frame.md` (device record and undo commands), `docs/messages.md` and `docs/recipes.md` (agent API contracts), `docs/research.md` (upstream findings and constraints), and `CREDITS.md` (attribution and license).
