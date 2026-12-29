# Kitchen Frame on a Samsung TV (Tizen)

The frame's dashboard as a Samsung TV app, run with the remote. It's the same Svelte app as
`dashboard/`, built a second time for the TV's web engine, plus a thin TV layer
(`dashboard/src/platform/tv/`) and packaging (`tizen/`). It talks to the same Cloudflare Worker as the
frame. Nothing on the Worker changes, and the frame's own build is unchanged.

Target: Samsung UN43TU7000BXZA (2020 TU7000), Tizen 6.0, ARMv7, firmware T-KSU2EAKUC-REL-202511120507.
Its web runtime is Chromium 76.

## What carries over

| Frame feature | On the TV | Notes |
| --- | --- | --- |
| Home: clock, weather, today and upcoming events, tasks | Yes | |
| Calendar: week and month, paging, event details | Yes | OK on an event shows its full time and place |
| Groceries and Tasks (Todoist): view, complete, add | Yes | Adding uses the TV's on-screen keyboard (optional) |
| Recipes: Explore, Saved, open, save, add ingredients to Groceries | Yes | |
| Clock screen and iCloud slideshow after idle, night dimming | Yes | Play starts it; any key wakes. Photos over about 3.2 MP are skipped (see below) |
| Agent messages, pushed live | Yes | Shown full screen. OK on × dismisses everywhere, as on the frame; Back never dismisses |
| Light/dark by sunrise and sunset, Settings, demo mode | Yes | |
| Music tab (Home Assistant) | Only if configured | Needs `HA_URL`/`HA_TOKEN` in `.tv.vars`; off by default |
| Read messages aloud | Off by default | The frame already announces each message; two screens would say it twice |
| Brightness | No | That's the Android kiosk's bridge; the TV has its own picture settings |
| Auto-update when a new version is deployed | No | The app is packaged; rebuild and reinstall to update (see Upgrade) |

## Remote control

| Key | Does |
| --- | --- |
| Arrows | Move focus (blue ring) to the nearest control that way. Left/Right stay in the row |
| OK | Press the focused control |
| Back | Close the sheet, recipe or add field. Then back to Home, then exit the app. With a message up: focus its × |
| Play / Play-Pause | Clock screen and slideshow |
| CH+ / CH− | Next / previous tab |
| 1–6 | Jump to a tab |
| Red | Connect panel (Worker address and key) |
| Any key on the clock screen | Back to the dashboard |

Volume, Home, Source and Power stay with the TV. Long event lists, recipe steps and long messages
get focus as a block when they overflow, and Up/Down scroll them.

## How it's built

- `npm run build:tv` in `dashboard/` runs `vite.tv.config.js`. It outputs `dashboard/dist-tv/`: one
  classic script, one stylesheet and relative paths, targeting Chromium 76.
- `scripts/legacy-css.js` makes the CSS work on Chromium 76. Two things the shared views use would
  break there:
  - Svelte's `:where()` scoping (Chromium 88): every rule using it would be dropped.
  - Flex `gap` (Chromium 84): it's emitted as `> * + *` margins instead.
- `platform/tv/polyfills.js` adds `String.prototype.replaceAll`, which Svelte's runtime calls.
- `platform/tv/tv.css` has the focus ring and the remaining Chromium 76 fixes:
  - square recipe cards without `aspect-ratio`;
  - an absolutely positioned `<button>` (the clock screen) that wouldn't stretch.
- Screen: TV web apps get a 1920×1080 page; the 4K panel upscales the TV's 1080p graphics. The
  views are laid out for 1280×720, so `main.js` zooms the page 1.5× to fill it. That keeps one bitmap
  per layer at 1080p, about a quarter of 4K's memory. The Worker already stores slideshow photos at
  1920 px.
- Checked on a desktop Chromium 76 (`tools/drive-chromium76.mjs`, driven with remote keys and
  screenshots). That catches what the old engine refuses. It isn't the TV: no Tizen APIs, no Samsung
  fonts, a different GPU.

## Background, memory and offline

- **Hidden** (another app or Home opened): no polling, the message socket closes, the slideshow
  stops and releases its photos, and the clock screen doesn't arm. Back in front, it catches up at
  once (messages, calendar, the open list) and shows the same screen.
- **Closed by the TV:** this model may end hidden web apps rather than pause them. The open tab,
  calendar view, recipe pane, settings and last good data are saved, so a fresh start comes back
  where you were, without waiting on the network.
- **Polling** is the frame's: calendar every 5 minutes, weather every 15, the open list every minute,
  photos every 5 minutes only while the slideshow shows them. Messages are pushed.
- **Offline:** the last good copy shows, marked "Offline · <time>" or "Couldn't refresh · saved
  list", with a retry.
- **Images:** at most two slideshow layers exist at once, plus one slide preloaded. A photo over
  3.2 megapixels (an old full-size copy the Worker hasn't resized yet) is skipped on the TV rather
  than decoded (about 48 MB each at 12 MP).
- **Screen saver: not working yet.** The app asks the TV to turn its screen saver off while it's in
  front (Samsung's `webapis.appcommon`). On the TV, that call currently fails ("Please check dynamic
  library of this pepper plugin"): `webapis.js` loads a plugin `<object>` and the package's CSP
  (`object-src 'none'`) blocks it. Relaxing `object-src` should fix it, but that's untested, so the
  TV's own screen saver may cover a dashboard nobody touches. The slideshow (Play, or after the idle
  time) is unaffected. The TV's "Auto Power Off" applies either way.

## Privacy and keys

- The Worker key (DASHBOARD_KEY) reads the calendar, lists and photos. There are two ways to give
  it to the TV:
  1. **Built in** (`tizen/.tv.vars` → `frame-config.js` inside the .wgt). The package is then as
     private as the key: it stays in `tizen/dist/` (gitignored, mode 600). Don't share or publish it.
  2. **Typed on the TV** (Connect panel, Red key). Use the on-screen keyboard or a phone keyboard
     via SmartThings. It's checked against the Worker and stored on that TV only. Disconnect
     forgets it.
- The keyed package may only reach that Worker, TheMealDB's photos and (if set) Home Assistant
  (`<access>` and CSP in `config.xml`). The no-key package must reach whatever address is typed in,
  so it allows any https/wss host.
- No service, background process, open port, root or extra privilege: `internet` and
  `tv.inputdevice` (remote keys) only.

## Build

Needs Node 22+ and `openssl`.

```sh
cp tizen/tv.vars.example tizen/.tv.vars   # fill in FRAME_URL and FRAME_KEY
node tizen/build.mjs                       # → tizen/dist/KitchenFrame.wgt
node tizen/build.mjs --demo                # no Worker or key inside → KitchenFrame-demo.wgt
```

The build runs the TV build, writes `config.xml` and `frame-config.js`, signs, re-verifies both
signatures, and writes the .wgt with a manifest of file hashes. App ID `KtchnFrm01.KitchenFrame`,
package `KtchnFrm01`.

### Signing

The signer is `lib/signing.mjs`: W3C widget signatures in Tizen Studio's format, RSA-SHA512.

- **Author:** a key made on first build in `tizen/.signing/` (gitignored, owner-only). It's
  certified by the public *Tizen Developers CA*. The TV accepts an update only from the same author
  key, so **back up `tizen/.signing/author-key.pem` and `author-cert.pem`**. Losing them means
  uninstalling (and losing the app's saved settings) before the next install.
- **Distributor:** Tizen's public SDK distributor certificate (`sdk-public`). This is the chain
  this TV's developer mode already accepted for TizenBrew and the Home launcher. It's downloaded
  from download.tizen.org and checked against a pinned SHA-256.
- **Expiry: the Tizen Developers CA ends 2027-01-01**, so the author certificate does too. Expect
  the TV to refuse installs and updates signed this way after that date. An installed app is not
  expected to stop, but that's unverified. To keep installing after that, sign with a Samsung
  certificate made for this TV (Tizen Studio Certificate Manager → Samsung, tied to the TV's DUID).
  That's a separate author key, so that first install is a fresh install.
- No partner-level signing is needed: the app asks for no partner privileges.

## Install, launch, upgrade, uninstall

The TV must be in Developer Mode with this Mac's IP as Host PC IP. On this TV it already is,
because TizenBrew and the Home launcher are installed that way.

```sh
TV=<tv-ip> SDB=/path/to/sdb node tizen/install.mjs --launch   # install KitchenFrame.wgt and start it
TV=<tv-ip> SDB=/path/to/sdb node tizen/install.mjs --demo     # install the no-key build instead
TV=<tv-ip> SDB=/path/to/sdb node tizen/install.mjs --launch-only
TV=<tv-ip> SDB=/path/to/sdb node tizen/install.mjs --uninstall
```
(`TV` can also be set in `tizen/.tv.vars`.)

- The app then appears in Apps as **Kitchen Frame** and opens like any app. It isn't the TV's Home
  and doesn't change routing, startup or other apps.
- **Upgrade:** bump `version` in `tizen/package.json`, rebuild, install again. Saved settings stay,
  as long as the author key is the same.
- **Uninstall:** `--uninstall`, or on the TV: Apps → Settings → Kitchen Frame → Delete. That
  removes the app and its stored key and settings.
- **Recovery:**
  - Install rejected: the log is in `tizen/dist/logs/`.
  - `Invalid certificate chain`: check the author key and expiry.
  - App starts blank: it shows "Couldn't start: …" with the error, and retries a stuck start three
    times.
  - App unusable: Back exits it, Home leaves it, and uninstall removes it completely. Nothing it
    does persists outside its own storage.

## TizenBrew

TizenBrew 2.x is the installed version (`xvvl3S1bvH.TizenBrewStandalone`). It loads *modules* by
name, `npm/<package>` or `gh/<user>/<repo>`, and fetches them from cdn.jsdelivr.net. App modules
are then served at `http://127.0.0.1:8081/module/…` inside TizenBrew. That has three consequences:

- **Installing means publishing.** The module has to be a public npm package or GitHub repo.
  `node tizen/tizenbrew.mjs` builds `tizen/dist/tizenbrew/` and `kitchen-frame-tv-<v>.tgz`, ready
  for `npm publish` or a public repo, but publishes nothing.
- **No key inside**, ever. It starts with demo data, and the Connect panel takes the address and
  key on the TV.
- **Shared storage.** Every TizenBrew app module runs on that one origin, so another app module you
  add could read the stored key. Prefer the WGT for daily use.

On the TV: TizenBrew → Module manager → Add → `npm/kitchen-frame-tv` (or `gh/<user>/<repo>`), then
open Kitchen Frame from TizenBrew's list. A module isn't a standalone app: it runs inside TizenBrew,
needs internet to load, and TizenBrew itself must be running.

## Validated so far

On the TV (UN43TU7000, 2026-10-18). Keyed build installed with `install.mjs`, then debug-launched
and inspected over DevTools:

- **Install and start.** The TV accepted this signer's package ("install completed", in the
  registry). It reached its first screen with no script errors, and DOMContentLoaded came about
  2.0 s after navigation start.
- **Engine and screen.** Chromium **76.0.3809.146**, Tizen 6.0, page **1920×1080 at DPR 1**, so the
  zoom is 1.5 as designed. `tizen` and `webapis` are available.
- **The Worker works unchanged.** A request from the packaged app (origin `file://`) to the Worker
  came back as a readable HTTP 401 without the key, so the TV doesn't apply CORS to packaged apps.
  With the key, weather, tasks, photos and recipes all loaded.
- **Remote.**
  - Someone with the physical remote moved focus to Start slideshow and pressed OK (key code 13),
    and the slideshow ran with real album photos.
  - Over DevTools: a key woke it to Home; arrows and OK switched tabs; Groceries' Add was reachable.
  - Recipes showed 81 square photo cards; OK opened a recipe (15 ingredients, 8 steps), and Back
    returned to Home in two steps. Play restored the slideshow.
- JS heap about 10 MB.

Second window, same day, clean build:

- Installed over the first build with saved settings kept, and started in about 1.2 s.
- Home opened the TV's Home overlay (the Samsung workspace's dock) over the app. The app stayed
  alive and visible: same page, no visibility change.
- Back closed the overlay and focus returned to the app's Home tab. Back again at Home exited the
  app.

Still open on the TV:

- A full background and return (opening another app, then coming back): resume or restart.
- The screen saver (blocked; see above) and the slideshow's memory over a long run.
- `Page.captureScreenshot` doesn't answer on the TV, so `drive.mjs` "shot" steps hang there. Use
  "eval" steps on the TV.

On a desktop Chromium 76 at 1920×1080 with remote keys:

- Home, Calendar week paging, tab keys, completing a task with OK;
- Settings by remote, Back at every level;
- the clock screen and wake, the Connect panel;
- no script errors.

The device checklist is in `tizen/DEVICE-CHECKS.md`.
