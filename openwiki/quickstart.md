---
type: guide
title: Quickstart
description: Entry point to this repository's wiki - what the kitchen-frame dashboard is, the two runtime targets and their commands, the rules that apply to every change, and which page to read for each kind of task.
tags: [quickstart, overview, routing, getting-started]
verified:
  - by: openwiki/0.7.2
    at: 2026-12-29T18:01:38.058Z
sources:
  - id: openwiki-source-164e2da859b5277df81c7d94
    resource: repo://.github/workflows/ci.yml
  - id: openwiki-source-8037e2358a2c4f9b2c722a11
    resource: repo://AGENTS.md
  - id: openwiki-source-a2371d6362e5db4bc834ad03
    resource: repo://CLAUDE.md
  - id: openwiki-source-ef1547a00ac663dc346d3ac5
    resource: repo://dashboard/.dev.vars.example
  - id: openwiki-source-51dca17ef0b6465be67eaf89
    resource: repo://dashboard/package.json
  - id: openwiki-source-514f617424296bf803eef9f3
    resource: repo://dashboard/src/diag.js
  - id: openwiki-source-e445b2c9ec766aa6a4917d15
    resource: repo://dashboard/vite.config.js
  - id: openwiki-source-a50073baaf6efed4c04ddbde
    resource: repo://dashboard/vite.tv.config.js
  - id: openwiki-source-0d4db84e2b7fee7556be759e
    resource: repo://dashboard/wrangler.jsonc
  - id: openwiki-source-28fc9369ef5fcb7aea5d2dcd
    resource: repo://docs/frame.md
  - id: openwiki-source-8db42e3412ccc1d4de62c0f6
    resource: repo://kiosk/build.sh
  - id: openwiki-source-23775c3de52f3ab95a13cb8b
    resource: repo://README.md
  - id: openwiki-source-c9b448ffc3cf67e022757775
    resource: repo://tizen/build.mjs
  - id: openwiki-source-80cb96fea39761ea7e25c13f
    resource: repo://tizen/README.md
generated: { by: "openwiki/0.7.2", at: "2026-12-29T18:01:38.058Z" }
---

# Quickstart

**What this is:** a family dashboard for a rooted Pastigio FRAME156 Android photo frame in a
kitchen, and — from the same source — a Samsung TV app driven with the remote. A tiny Android kiosk
app (`kiosk/`) shows a Svelte 5 web app (`dashboard/src/`) served by one Cloudflare Worker
(`dashboard/worker/`). The Worker proxies the family calendar, weather, Todoist lists, an iCloud
photo album and TheMealDB, and hosts a Durable Object that pushes messages from AI agents to the
screen. The frame talks to Home Assistant directly on the LAN for music and speech. Start with
[system architecture](./overview/system-architecture.md).

Before asking an agent to pull just-in-time context from OpenWiki, read the retrieval discipline
in [AGENTS.md](../AGENTS.md).

## Two runtime targets, one app

The same views, state and API client are built twice, for two very different web engines. A change
to `dashboard/src/` has to hold up on both.

| | Android frame | Samsung TV |
| --- | --- | --- |
| Engine | WebView 106 (Android 8.1) | Chromium 76 (Tizen 6) |
| Build | `dashboard/vite.config.js` → `dashboard/dist/`, served by the Worker | `dashboard/vite.tv.config.js` → `dashboard/dist-tv/`, packaged into a signed `.wgt` |
| Shell | `kiosk/` (HOME launcher, one full-screen WebView) | `dashboard/src/platform/tv/` + `tizen/` |
| Input | touch | remote control (spatial focus) |
| Updates | reload after a deploy | rebuild and reinstall the package |

## Run, test, build, deploy

Everything except the two device packages runs from `dashboard/`:

```sh
cd dashboard
npm install
npm test            # node --test worker/*.test.js
npm run dev         # local app + Worker; open /?key=<DASHBOARD_KEY> once
npm run build       # frame build (vite.config.js) into dashboard/dist/
npm run build:tv    # TV build (vite.tv.config.js) into dashboard/dist-tv/, Chrome 76
npm run deploy      # vite build && wrangler deploy
```

Then tap Settings → Reload on the frame to load the new build; the TV needs a fresh package.
The two device artifacts are built from the repository root:

```sh
kiosk/build.sh                      # Android kiosk APK → kiosk/build/frame.apk (needs JDK 17 + Android SDK 34)
node tizen/build.mjs                # TV package → tizen/dist/KitchenFrame.wgt (signs it; needs tizen/.tv.vars)
node tizen/build.mjs --demo         # no Worker or key inside → KitchenFrame-demo.wgt
```

Secrets, bindings, signing keys, install steps and Cloudflare plan usage:
[build, deploy and configuration](./operations/build-deploy-and-configuration.md).

## Rules that apply to every change

- The frame runs **WebView 106** (and the design floor is Android 6 / Mali-400) on a slow CPU and
  GPU: no `oklch()`, `color-mix()`, CSS nesting, `:has()` or 4/8-digit hex; flat fills, no
  shadows/blurs; keep `build.target: 'chrome106'` and `cssTarget: 'chrome61'` in
  `dashboard/vite.config.js`; mount only the visible view. See
  [views and design system](./frontend/views-components-and-design-system.md).
- After changing `dashboard/src/`, also run `npm run build:tv`: `scripts/legacy-css.js` lowers
  `:where()` and flex `gap` for Chromium 76, but anything else newer than Chromium 76 needs a
  fallback in `dashboard/src/platform/tv/` (as `aspect-ratio` and `replaceAll` have). See
  [TV app runtime](./platform/tv/tv-app-runtime-and-remote.md).
- Measure with `?diag` (fps, jank, DOM count, image megapixels, heap) before and after a
  performance change; animate only `transform` and `opacity`; never decode a full-resolution phone
  photo on the frame; no per-second timers where per-minute ones do.
- Feeds poll only while visible, one request at a time, and unchanged data must not re-render —
  reuse `every()`, `single()` and `changed()` rather than adding ad-hoc timers. See
  [app shell and polling](./frontend/app-shell-state-and-polling.md).
- Secrets stay on the Worker (or, for Home Assistant, only on the frame or TV). Never print or
  commit values from `.prod.vars`, `.dev.vars`, `.frame.vars` or `tizen/.tv.vars`.
- Verify UI in a headless browser at 1280×720 (demo mode), not by operating the family's frame;
  verify the TV in a desktop Chromium 76 or over its DevTools port before touching the television.
  See [tests and verification](./testing/tests-and-verification.md).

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
| Change the TV remote, focus model, scaling or lifecycle | [TV app runtime: remote, scaling and lifecycle](./platform/tv/tv-app-runtime-and-remote.md) |
| Change TV packaging, signing, install or TizenBrew | [TV packaging, signing and install](./platform/tv/tizen-packaging-signing-and-install.md) |
| Deploy, configure secrets, or check Cloudflare usage | [Build, deploy and configuration](./operations/build-deploy-and-configuration.md) |
| Add or fix tests, or verify a UI change | [Tests and verification](./testing/tests-and-verification.md) |

## Wiki hierarchy

- **overview/** — [system architecture](./overview/system-architecture.md): the pieces, the trust
  boundaries and the link map.
- **worker/** — [routing, auth and caching](./worker/routing-auth-and-caching.md).
- **feeds/** — [calendar](./feeds/calendar.md), [weather and theme](./feeds/weather-and-theme.md),
  [Todoist lists](./feeds/todoist-lists.md), [photos and slideshow](./feeds/photos-and-slideshow.md).
- **features/** — [agent messages](./features/agent-messages.md), [recipes](./features/recipes.md).
- **frontend/** — [app shell and polling](./frontend/app-shell-state-and-polling.md),
  [views and design system](./frontend/views-components-and-design-system.md).
- **integrations/** — [Home Assistant: music and speech](./integrations/home-assistant-music-and-speech.md).
- **device/** — [kiosk app and the frame](./device/kiosk-app-and-frame.md).
- **platform/tv/** — [TV runtime](./platform/tv/tv-app-runtime-and-remote.md),
  [TV packaging and install](./platform/tv/tizen-packaging-signing-and-install.md).
- **operations/** — [build, deploy and configuration](./operations/build-deploy-and-configuration.md).
- **testing/** — [tests and verification](./testing/tests-and-verification.md).

Human-facing docs in the repo: `README.md` (setup), `AGENTS.md` (OpenWiki retrieval discipline),
`docs/frame.md` (device record and undo commands), `docs/messages.md` and `docs/recipes.md`
(agent API contracts), `docs/research.md` (upstream findings), `tizen/README.md` (TV build,
remote keys, signing, install, TizenBrew), `tizen/DEVICE-CHECKS.md` (on-TV checklist and results),
`DESIGN.md` / `PRODUCT.md` (design and product briefs), `CLAUDE.md` (agent rules).
