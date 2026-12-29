---
type: "Reference"
title: "TV app runtime: remote, scaling and lifecycle"
openwiki_generated: true
verified:
  - by: openwiki/0.7.2
    at: 2026-12-29T18:01:38.058Z
sources:
  - id: openwiki-source-e750a1456d0e2124c9a44bd5
    resource: repo://dashboard/scripts/legacy-css.js
  - id: openwiki-source-136e4998beec00d02c60296f
    resource: repo://dashboard/src/lib/api.js
  - id: openwiki-source-34e00111e7d20c4cdac2b34c
    resource: repo://dashboard/src/lib/slides.js
  - id: openwiki-source-3a4039a222339b2ae26827c1
    resource: repo://dashboard/src/lib/state.svelte.js
  - id: openwiki-source-2eadf69dd6a3da7f4e78dd11
    resource: repo://dashboard/src/platform/tv/config.js
  - id: openwiki-source-50c75fb618f4034fd8b64720
    resource: repo://dashboard/src/platform/tv/Connect.svelte
  - id: openwiki-source-99c4e53a1c4a88b1d815be0f
    resource: repo://dashboard/src/platform/tv/index.html
  - id: openwiki-source-1e200d147501eda6f92dad13
    resource: repo://dashboard/src/platform/tv/lifecycle.svelte.js
  - id: openwiki-source-ecaa1558635a0557e07091ed
    resource: repo://dashboard/src/platform/tv/main.js
  - id: openwiki-source-90f125473b1f0a83168290d8
    resource: repo://dashboard/src/platform/tv/polyfills.js
  - id: openwiki-source-a4068993d3e5332a3eacbd1e
    resource: repo://dashboard/src/platform/tv/public/boot.js
  - id: openwiki-source-17ad239d545ae4a626b97cb0
    resource: repo://dashboard/src/platform/tv/remote.js
  - id: openwiki-source-f46d6e084d657bbf2c9dbefb
    resource: repo://dashboard/src/platform/tv/tizen.js
  - id: openwiki-source-c6ab41d2c60e61a512f2f030
    resource: repo://dashboard/src/platform/tv/tv.css
  - id: openwiki-source-0709ad466b2ea97742fcdea4
    resource: repo://dashboard/src/views/Ambient.svelte
  - id: openwiki-source-b1a66f44fa52ae21cd5c82ec
    resource: repo://dashboard/src/views/Week.svelte
  - id: openwiki-source-a50073baaf6efed4c04ddbde
    resource: repo://dashboard/vite.tv.config.js
  - id: openwiki-source-7f0b8cb3f8e7dca9d85b78c6
    resource: repo://tizen/DEVICE-CHECKS.md
  - id: openwiki-source-80cb96fea39761ea7e25c13f
    resource: repo://tizen/README.md
  - id: openwiki-source-af76bee2b26ba592be1d08d4
    resource: repo://tizen/tools/drive.mjs
generated: { by: "openwiki/0.7.2", at: "2026-12-29T18:01:38.058Z" }
---


# TV app runtime: remote, scaling and lifecycle

The Samsung TV app is the same Svelte dashboard (`dashboard/src/App.svelte`) wrapped by a thin
platform layer in `dashboard/src/platform/tv/`. It is built a second time for the TV's web engine —
Chromium 76, Tizen 6 — into a single classic script and a single stylesheet that run from a packaged
`file://` origin. Nothing in the shared views branches on being on a TV; the TV layer supplies:

- a build and a stylesheet lowering pass for the old engine (`vite.tv.config.js`,
  `scripts/legacy-css.js`, `tv.css`),
- boot-time configuration from `frame-config.js` and a zoom that fills the 1920×1080 page,
- a spatial focus engine and remote key map (`remote.js`),
- a Connect panel for typing a Worker address and key on the TV (`Connect.svelte`),
- background pause/resume and tab restore (`lifecycle.svelte.js`),
- thin guarded wrappers for the Tizen/Samsung product APIs (`tizen.js`).

Packaging, signing and installation of `dashboard/dist-tv/` into a `.wgt` are covered by
[TV packaging, signing and install](tizen-packaging-signing-and-install.md); the shared state that
`pause()`/`resume()` drive is in
<!-- openwiki: broken internal link [../frontend/app-shell-state-and-polling.md] file "../frontend/app-shell-state-and-polling.md" does not exist. Fix the href or restore the target, then delete this comment. -->
[app shell, state and polling](../frontend/app-shell-state-and-polling.md).

## The second Vite build

`npm run build:tv` in `dashboard/` runs `vite build -c vite.tv.config.js`, writing
`dashboard/dist-tv/`. The config is deliberately narrow:

| Setting | Value | Why |
| --- | --- | --- |
| `root` | `src/platform/tv/` | The TV `index.html` is the entry |
| `base` | `./` | Assets load from the installed package's relative paths |
| `build.target` / `cssTarget` | `chrome76` | Syntax and CSS are lowered to the TV engine |
| `build.cssCodeSplit` | `false` | Exactly one stylesheet, so the legacy-CSS pass can rewrite it |
| `rollupOptions.output` | `format: 'iife'`, `inlineDynamicImports` | One classic script, no module graph at runtime |
| `modulePreload` / `assetsInlineLimit` | `false` / `0` | No modulepreload links, no inlined data assets |

Two post-build plugins run on top of the Svelte plugin:

1. **`classicScript()`** (inline in `vite.tv.config.js`, `apply: 'build'`, `enforce: 'post'`)
   rewrites the emitted HTML. Vite's `<script type="module" crossorigin src="...">` becomes a
   `<script defer src="...">` moved to the end of `<body>`, and the `crossorigin` attribute is
   dropped from the stylesheet link. Older engines refuse module scripts from a packaged app's
   `file://` origin, so the bundle must be a classic deferred script that runs after
   `frame-config.js` and `boot.js`.
2. **`legacyCss()`** (`dashboard/scripts/legacy-css.js`) hooks `generateBundle` and rewrites every
   `.css` asset through `toChromium76()`. It fixes two things the shared views use that Chromium 76
   lacks:
   - **`:where()` scoping** (Chromium 88). Svelte wraps scoped selectors in `:where(.svelte-…)`;
     every rule using it would be dropped, so `:where(.class)` becomes `.class`. This raises
     specificity slightly, always on the more specific descendant rules, so intended overrides
     still win.
   - **Flex `gap`** (Chromium 84). `shimFlexGap()` parses the CSS, remembers which selectors are
     flex containers (by their last-compound class key, so a later override rule is recognised),
     and after any flex rule with `gap`/`row-gap`/`column-gap` inserts a sibling rule
     `sel > * + * { margin-left: … }` (row) or `margin-top: …` (column). Grid gaps are left alone
     because Chromium 76 supports them. The known approximation: a child that already sets its own
     margin on that side keeps its own value instead of gap + margin.

`tv.css` — imported from `main.js` and gated on `html.tv`, which `index.html` sets — carries the
remaining per-engine fixes plus the focus styling: a fallback for `aspect-ratio` (square recipe cards
via a `padding-top: 100%` `::before`), `word-wrap: break-word` standing in for
`overflow-wrap: anywhere`, explicit `100%` width/height on the absolutely positioned clock-screen
`<button class="standby">` (which otherwise shrinks to zero width on this engine), and focus-ring
rules for `button`, `input`, `[data-tv-scroll]`, photo cards, segmented tabs, task rows and
text-only buttons.

`polyfills.js` adds the one missing built-in the bundle actually calls: `String.prototype.replaceAll`
(Chromium 85), which Svelte's runtime uses whenever it creates a template. The polyfill honours
global `RegExp` arguments and function replacements, and throws the spec's `TypeError` for a
non-global regex.

## Boot order and why the first two modules matter

The TV `index.html` loads, in order: `./frame-config.js`, `./boot.js`, and the app bundle (rewritten
by `classicScript()` into a deferred script at the end of `<body>`). `main.js`'s static imports then
run in source order before any component code:

```mermaid
flowchart TD
  HTML["index.html: frame-config.js, boot.js, deferred bundle"] --> Poly["polyfills.js: String.prototype.replaceAll"]
  Poly --> Cfg["config.js: reads window.FRAME_CONFIG, sets window.FRAME_API"]
  Cfg --> Styles["style.css, tv.css"]
  Styles --> Mount["mount(App) into #app"]
  Mount --> Connect["mount(Connect) into a new body div"]
  Connect --> Offer{"api and savedApi both empty, not offered before?"}
  Offer -- yes --> Open["set frame-tv-connect-offered, open Connect"]
  Offer -- no --> Life
  Open --> Life["startLifecycle()"]
  Life --> Remote["startRemote()"]
  Remote --> Diag["startDiag(tvChecks())"]
  Diag --> Booted["window.__booted = true"]
```

What the order protects:

- **`config.js` before any app module.** `lib/api.js` captures `window.FRAME_API` in a top-level
  `const` the moment it is evaluated. `config.js` is the only writer of `window.FRAME_API` on the
  TV (the Worker origin with a trailing slash stripped, or `null` to mean "no requests at all", in
  which case `api()`, `socketUrl()` throw `Not connected`). If `config.js` stopped being imported
  first, every module would bind to the empty same-origin base instead of the Worker — or worse,
  to a stale base. `config.js` itself sets `window.FRAME_CONFIG`'s `key` into `frame-key`,
  `haUrl`/`haToken` into `frame-ha-url`/`frame-ha-token`, and `diag` into `frame-diag`.
- **`polyfills.js` first of all.** It is ESM-imported ahead of `config.js`; Svelte's runtime and the
  CSS/JS bundle paths call `replaceAll` during template creation, so it must exist before any
  Svelte module evaluates.
- **`frame-config.js` and `boot.js` are plain (non-module) scripts in `<head>`/`<body>` order.**
  `frame-config.js` is a one-line placeholder (`window.FRAME_CONFIG = {}`) in the repo that the WGT
  build overwrites with the Worker URL and key. `boot.js` installs an `error` listener that paints
  "Couldn't start: …" into `#boot` instead of leaving a blank TV, and a 15-second watchdog that
  reloads up to three times (counter in `sessionStorage` `boot-tries`) if `window.__booted` is not
  set and no failure was shown. `main.js` sets `window.__booted = true` only after the app, Connect
  panel, lifecycle, remote and diagnostics have all started.

### What boot configures

`config.js` resolves the Worker address as `cfg.api || saved` (where `saved` is the localStorage value
`frame-tv-api` written by the Connect panel), and exports `savedApi` (the stored address, empty when
the package carries its own) plus the raw `config` object. It also applies TV-specific defaults:

- **No address at all** → `demo` on and a marker `tv-demo-auto` on, so the app shows sample data.
- **Address present and `tv-demo-auto` set** → the first launch with a real Worker flips `demo` off
  and clears the marker, so a packaged keyed build moves itself off demo once.
- **No `frame-announce` value** → read-aloud defaults to `off` (the kitchen frame already speaks
  each message; two screens would announce twice).

`main.js` then applies the TV-only runtime limits and starts the pieces in order: `fit()` and its
`resize` listener, `limits.maxPixels = 3.2e6` (see [scaling and memory](#scaling-and-memory)),
`restoreTab()`, clearing `#app` (which removes the "Starting…" node), mounting `App` and `Connect`,
offering the Connect panel once when there is no Worker and no stored address, then
`startLifecycle()`, `startRemote()` and `startDiag(tvChecks())`.

`tvChecks()` supplies extra lines for the on-screen diagnostics overlay when the build was made with
`--diag`: whether `tizen`/`webapis` exist, the current zoom, the last key code seen, the start time,
how many times the page has returned from the background, and — when `config.probe` is set — whether
a cross-origin `fetch` to the probe URL returned a readable status or was blocked.

## Scaling and memory

The shared views are laid out for a 1280×720 frame. TV web apps get a 1920×1080 page (the panel
upscales the 1080p graphics plane), so `fit()` zooms the page by
`z = Math.min(innerWidth / 1280, innerHeight / 720) || 1` — 1.5 at 1920×1080 — and re-runs on resize.
A single 1080p bitmap per layer costs about a quarter of 4K's memory.

Because this engine applies `zoom` to `100vw`/`100vh` as well, using viewport units for full-screen
boxes would scale them twice. `fit()` therefore also publishes `--tv-w` and `--tv-h` as
`innerWidth / z` and `innerHeight / z`, and `tv.css` restates `.stage` and the Music tab's
`.wrap > .top` grid and `.art` height in terms of those custom properties (with `100vw`/`100vh` only
as the fallback). New full-screen or zoom-sensitive CSS must use `--tv-w`/`--tv-h`, not viewport
units.

`main.js` sets `limits.maxPixels = 3.2e6` on the slideshow module's `{ maxPixels }` object. Photos
are stored at 1920 px wide by the Worker; anything larger is skipped rather than decoded (an old
12 MP original would cost roughly 48 MB decoded on the TV).

## Remote control and the focus model

`remote.js` adds remote navigation to the unchanged, touch-first views. It never watches
view-specific events; it decides where focus goes from DOM queries and geometry. That makes the class
names, roles and element types it queries part of the contract with the views — renaming one silently
loses the behaviour.

### Key map

`startRemote()` calls `registerKeys()` (Tizen input-device registration) and installs one `keydown`
listener. The handled codes:

| Key | Code | Action |
| --- | --- | --- |
| Arrow keys | 37/38/39/40 | `move(dir)` — see below; ignored when a text field or range owns that arrow |
| OK / Enter | 13 | Click the focused `BUTTON`; if focus is then lost, `recover()` 450 ms later (the pressed control may have disappeared) |
| Back | 10009 | `back()` — one level out, or exit the app from Home |
| Esc | 27 | Same as Back, except inside an `<input>` where it is left for the on-screen keyboard |
| Play / Play-Pause | 415 / 10252 | `startSlideshow()` unless a message cover (`.cover`) is up |
| Red | 403 | Toggle the Connect panel |
| CH+ / CH− | 427 / 428 | Next / previous tab |
| 1–6 | 49–54 | Jump straight to tab index 0–5 (ignored while Connect is open or an input is focused) |
| Any key on the clock screen | — | `exitIdle()` and focus the selected tab, unless a message or Connect panel owns keys |

A `mousedown` capture listener blurs the active element, so pointer use (touch remote or mouse) does
not leave a focus ring behind.

### Candidates, scrollers and layers

- **Candidates** are `button:not([disabled]), input:not([disabled]), [data-tv-scroll]` inside the
  active layer, filtered to elements with a non-zero box and `visibility !== 'hidden'`. An
  interactive thing must be a real `<button>` or `<input>` to be reachable; a `disabled` button is
  skipped, which is how pager arrows at the ends stop taking focus.
- **Scrollable text blocks** are found with a fixed selector list — `.cal .scroll`,
  `.month .list .events`, `.steps .scroll`, `.cover .body`. `markScrollers()` marks any matching
  element that overflows (`scrollHeight > clientHeight + 4`) and contains no button with
  `data-tv-scroll` and `tabIndex = 0`; the mark is removed when it stops overflowing. A marked block
  consumes Up/Down by 60 % of its visible height until it reaches its end, then focus moves on. A new
  long-text region must be added to that list to be scrollable by remote.
- **Layers** restrict where focus may go, resolved in order: `.tv-connect` (Connect panel), `.cover`
  (an agent message), `[role="dialog"]` (Settings), `.detail` (open recipe), `.stage` (the whole
  app), `document.body`.

`nearest()` scores each other candidate by distance along the move direction plus a heavier penalty
for sideways offset plus a small centre-offset term (`main + cross * 3 + offset * 0.1`), skipping
anything behind the current box (`main < -6`). For Left/Right, `reach` is the current element's
height (minimum 120 px) and anything whose vertical `cross` exceeds it is skipped — so Left/Right
stay inside the same row band and do not climb from a column into the top bar — while Up/Down may
cross columns.

When the active layer has no focused element, `recover()` focuses the candidate nearest the last
focused rectangle (remembered in `last`), falling back to the layer's `[aria-selected="true"]` or its
first candidate. `focusTab()` focuses the selected tab (`nav[role="tablist"] [aria-selected="true"]`)
after a `tick()`, or recovers when the Connect panel is open. Entering and leaving the Connect panel
and every tab switch go through it.

`fieldOwns()` keeps arrows with a focused input: a `range` input (the volume slider) keeps Left/Right
always, and a text input keeps Left/Right until the caret reaches the start (Left) or end (Right).

### The Back ladder

`back()` peels one layer at a time and never dismisses a message:

```mermaid
flowchart TD
  B["Back or Esc"] --> C{"Connect open?"}
  C -- yes --> C1["close Connect, focusTab()"]
  C -- no --> M{".cover present?"}
  M -- yes --> M1["focus its .x (message is never dismissed by Back)"]
  M -- no --> S{"ui.settingsOpen?"}
  S -- yes --> S1["close Settings, focus the Settings gear"]
  S -- no --> R{".detail .back?"}
  R -- yes --> R1["click it, recover()"]
  R -- no --> A{"add form open?"}
  A -- yes --> A1["click its cancel button, recover()"]
  A -- no --> I{"ui.idle?"}
  I -- yes --> I1["exitIdle(), focusTab()"]
  I -- no --> T{"ui.tab !== 'home'?"}
  T -- yes --> T1["ui.tab = 'home', focusTab()"]
  T -- no --> X["exitApp()"]
```

`exitApp()` asks Tizen to exit the current application (`tizen.application.getCurrentApplication().exit()`)
and falls back to `window.close()` in a desktop browser.

### Tizen API wrappers

`tizen.js` guards every call so the same bundle also runs in a desktop browser (`typeof tizen ===
'undefined'` short-circuits). `registerKeys()` prefers `tizen.tvinputdevice.registerKeyBatch(names)`
and falls back to per-key registration, skipping keys a remote lacks; the default list is the media,
channel, Red and 1–6 keys the app handles beyond arrows/OK/Back — those must be registered before the
app receives them. `screenSaver(on)` calls `webapis.appcommon.setScreenSaver(...)` inside a
`try/catch`. On the TV this call currently fails because the package CSP (`object-src 'none'`) blocks
the plugin object `webapis.js` loads; it is swallowed, so the TV's own screen saver can still cover an
idle dashboard. See the packaging page for the CSP context.

## The Connect panel

`Connect.svelte` is the only UI that writes the TV's Worker address and key. It is mounted into its
own `div` on `document.body` and controlled by a module-level `$state` object `connect = { open }`
that `remote.js` also imports. `main.js` opens it once on a TV with neither a packaged Worker nor a
stored address (`frame-tv-connect-offered` records that it was offered); afterwards the Red key
toggles it.

Fields are the address (prefilled with `savedApi` or `https://`) and the key, typed with the TV's
on-screen keyboard or a phone via SmartThings. On submit `save()`:

1. parses `new URL(url).origin` and requires an `https://` origin;
2. probes `GET <origin>/api/weather` with `Authorization: Bearer <key>` — cheap, private-data-free,
   and enough to check both values;
3. maps `401` to a wrong-key error, any other non-OK status to an HTTP error, and a network failure
   to a "couldn't reach" message;
4. on success stores `frame-tv-api`, `frame-key`, `frame-demo = off`, removes the `frame-tv-demo-auto`
   marker, and reloads the page so `config.js` re-reads `window.FRAME_API`.

`Disconnect()` removes `frame-tv-api` and `frame-key`, restores `frame-demo = on` and the
`tv-demo-auto` marker, and reloads. A module effect focuses the first input whenever the panel opens.
Because the panel reloads on save, the in-memory `connect.open` state never has to survive the change.

## Background, return and lifecycle

The TV hides the app when another app or Home opens, and low-memory models may end a hidden web app
rather than pause it. `lifecycle.svelte.js` handles both:

- **`restoreTab()`** runs before the app mounts. It reads `frame-tv-tab` and restores it into
  `ui.tab` only if it is one of the six known tab ids, and only restores `music` when
  `frame-ha-token` exists (the Music tab is otherwise not configured).
- **`startLifecycle()`** registers a root `$effect` that writes `ui.tab` back to `frame-tv-tab` on
  every change, binds `visibilitychange`: hidden → `pause()`, visible → `resume()` plus
  `screenSaver(false)`, and calls `screenSaver(false)` once at start.

### pause / resume

`pause()` and `resume()` live in the shared `lib/state.svelte.js` and are idempotent; the TV layer just
calls them. The behaviour that matters on the TV:

- **Hidden means paused.** `pause()` sets `ui.hidden`, clears the idle timer and closes the message
  WebSocket while nulling the handle so the reconnect loop sees `socket !== ws` and stops. The shared
  `every()` poller skips its callback while `ui.hidden`, the idle clock screen cannot be armed, and
  `Ambient` drops its slide layers (releasing decoded photos) when `ui.hidden` is true.
- **Return catches up once.** `resume()` clears `ui.hidden`, refreshes the clock and theme,
  re-opens the message socket, reloads messages, calendar and the current list, reloads photos when
  the clock screen is up and photos are allowed, and re-arms the idle timer — leaving the same screen
  visible.

```mermaid
stateDiagram-v2
  [*] --> Visible
  Visible --> Hidden: visibilitychange with document.hidden
  Hidden --> Visible: visibilitychange and document visible
  Visible --> Killed: TV ends hidden process
  Hidden --> Killed: TV ends hidden process
  Killed --> ColdBoot: next launch
  ColdBoot --> Visible: restoreTab() and cached feeds
```

### What survives a kill

A cold start after the TV ends the process comes back where the user was, without waiting on the
network, because the pieces are persisted separately and restored by their own owners:

| State | Storage key | Restored by |
| --- | --- | --- |
| Open tab | `frame-tv-tab` | `restoreTab()` before mount |
| Calendar week/month choice | `frame-cal-view` | `Week.svelte` on init |
| Recipes Explore/Saved mode and last card page | `frame-recipes-mode`, cached cards | `Recipes.svelte` |
| Settings (theme, idle, clock colour, night photos, demo, announce) | `frame-theme`, `frame-idle`, … | `ui` initial state in `state.svelte.js` |
| Worker address and key typed on the TV | `frame-tv-api`, `frame-key` | `config.js` at boot |
| Last good feed data | `frame-calendar`, `frame-photos`, `frame-todo`, … via `remember()`/`changed()` | `cached()` in `state.svelte.js` |

## Verifying changes on the TV engine

There are no unit tests for `platform/tv/` (`dashboard`'s `npm test` covers the Worker only). The
tools that actually exercise this layer are:

- **`tizen/tools/drive.mjs`** drives `dashboard/dist-tv/index.html` in a desktop Chromium 76 at
  1920×1080 (or attaches to the app on the TV over its debug port) with remote key events. It prints
  `window.__booted`, the viewport and zoom, reports page exceptions and console errors, and supports
  `key`, `shot`, `eval` and `wait` steps — on the TV use `eval` steps only, since
  `Page.captureScreenshot` does not answer there.
- **The diagnostics overlay** (`startDiag(tvChecks())`, build with `--diag`) shows the engine, page
  size, zoom, Tizen/webapis presence, the last key code, background-return count and the optional
  cross-origin probe.
- **`tizen/DEVICE-CHECKS.md`** is the on-device checklist for things a desktop Chromium 76 cannot
  show: physical remote key codes, background-return behaviour, screen saver and memory.

## Invariants to keep when changing this layer

- **Boot order.** `polyfills.js` and `config.js` must stay the first two imports of `main.js`; moving
  them after any module that reads `window.FRAME_API` breaks the Worker address silently.
- **One stylesheet, one classic script.** `legacyCss()` only rewrites what `vite.tv.config.js` emits;
  enabling `cssCodeSplit` or module output would bypass or break the Chromium 76 lowering.
- **DOM contracts with the views.** `remote.js` depends on `nav[role="tablist"] [role="tab"]`
  buttons, `[role="dialog"]`, `.cover`, `.tv-connect`, `.detail .back`, `form.add`, and the
  `SCROLLERS` class list; `tv.css` depends on `button.card`, `.seg`, `.row`, `.ing`, `.done`, `.more`,
  `.back`, `.gear`, `.swatch`, `.stage`, `.top`, `.art`, `.standby`. Focus targets must be real
  `<button>`/`<input>` elements; a `div` with a click handler is not reachable.
- **No viewport units for zoom-sensitive sizes.** Use `--tv-w`/`--tv-h`.
- **Anything new the old engine lacks** is either lowered at build time (selectors, flex `gap`) or
  added to `tv.css`/`polyfills.js`.
