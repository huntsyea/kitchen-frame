---
type: component
title: Kiosk app and the frame device
description: The Pastigio FRAME156 photo frame the dashboard runs on, and the Gradle-free Android kiosk app (com.huntsyea.frame) that boots into the dashboard, retries through the frame's 2008 boot clock, replaces its WebView when the renderer dies, and exposes the window.FrameKiosk brightness bridge to the page.
tags: [kiosk, android, webview, device, adb, frame156]
verified:
  - by: openwiki/0.7.2
    at: 2026-12-29T18:01:38.058Z
sources:
  - id: openwiki-source-164e2da859b5277df81c7d94
    resource: repo://.github/workflows/ci.yml
  - id: openwiki-source-1749acaa35a5ed1522bc474a
    resource: repo://dashboard/index.html
  - id: openwiki-source-ca659ddfa04bafbd6bb2161a
    resource: repo://dashboard/src/components/Settings.svelte
  - id: openwiki-source-28fc9369ef5fcb7aea5d2dcd
    resource: repo://docs/frame.md
  - id: openwiki-source-d704bf92ab046c61656748c7
    resource: repo://kiosk/AndroidManifest.xml
  - id: openwiki-source-8db42e3412ccc1d4de62c0f6
    resource: repo://kiosk/build.sh
  - id: openwiki-source-b73a7f32e78736cbd3e31ddc
    resource: repo://kiosk/src/com/huntsyea/frame/MainActivity.java
generated: { by: "openwiki/0.7.2", at: "2026-12-29T18:01:38.058Z" }
---

# Kiosk app and the frame device

The dashboard runs on one physical device: a **Pastigio FRAME156** (15.6", Frameo firmware). The
frame boots straight into a tiny Android app in `kiosk/` that shows the dashboard full screen in a
WebView. Everything the family sees is the web app served by the Cloudflare Worker; the kiosk's job
is only to load it reliably, keep it full screen, and bridge a couple of device features.

## The device

[`docs/frame.md`](../../docs/frame.md) is the device record: the identity read over ADB, every
change made to the frame, the command that undoes each one, and day-to-day notes. Don't copy those
lists — the file is the source of truth. The facts that shape the code:

| Property | Value | Consequence |
| --- | --- | --- |
| Android / WebView | 8.1.0 (API 27), SELinux permissive, WebView 106 | The web app targets Chrome 106 (no `oklch`, `color-mix`, CSS nesting, `:has`); see [views and design system](../frontend/views-components-and-design-system.md). |
| SoC / RAM | Rockchip RK3326, 32-bit userspace (`armeabi-v7a`), ~951 MB | Slow JS and image decoding, and the WebView renderer can be killed; the app avoids big DOMs, shadows and blur and rebuilds a dead WebView. |
| Screen | 1920×1080 at 170 dpi | The page uses a 1280px-wide viewport, so it renders at 1280×720 CSS px at 1.5×. |
| Clock | No battery-backed RTC (`/dev/rtc0` missing) | Every power-up starts at 2008-12-31 until Wi-Fi time sync, so the first HTTPS load fails certificate checks. |
| Trust store | Lacks DigiCert Global Root G2 | The frame can't fetch Apple's photo servers directly; the Worker proxies photos (see [photos](../feeds/photos-and-slideshow.md)). |
| Root | `su -c id` returns uid 0 with no prompt | Anything installed on the frame can get root; the Home Assistant token stored in its localStorage is therefore sensitive, and nothing untrusted should be installed. |

Practical consequence of the firmware: ADB only works with Frameo's **"Transfer from computer"**
setting turned off, and the USB link still drops for a few seconds now and then, so commands should
be retried rather than assumed failed.

## The kiosk app

`kiosk/` is a single activity, `com.huntsyea.frame.MainActivity`, built without Gradle by
`kiosk/build.sh`. There are no other classes, resources or dependencies: the whole Android side is
the manifest, the build script and one Java file.

### Build requirements

`kiosk/build.sh` expects:

- JDK 17
- Android SDK command-line tools
- `build-tools;34.0.0`
- `platforms;android-34`

Defaults point at Homebrew paths (`/opt/homebrew/share/android-commandlinetools` and
`/opt/homebrew/opt/openjdk@17`), overridable with `$ANDROID_HOME` and `$JAVA_HOME`. The script
checks that `aapt2`, `d8`, `zipalign`, `apksigner` and `platforms/android-34/android.jar` exist
before doing anything, and it `cd`s to its own directory so relative paths work and a space in the
project path is harmless.

### Build steps

The script runs the plain SDK toolchain in order:

1. `aapt2 link` turns `AndroidManifest.xml` and `android.jar` into an unsigned APK skeleton.
2. `javac -nowarn --release 8` compiles every `.java` under `src/` to `build/classes/`;
   `d8 --min-api 23` converts the classes to `classes.dex`, which is zipped into the APK.
3. `zipalign -f 4` produces `aligned.apk`.
4. `apksigner sign` signs it with `~/.android/debug.keystore` (generated with `keytool` on first
   use) and writes `kiosk/build/frame.apk`.

Versions are set at the top of the script: version name **1.4**, version code **5**, min SDK 23,
target SDK 27. `docs/frame.md` records the installed build (1.3) and the pending one (1.4).

### Continuous integration

`.github/workflows/ci.yml` has a `kiosk` job that runs on every pull request, every push to `main`
and `workflow_dispatch`: it checks out the repo, installs Temurin JDK 17, runs `sdkmanager` for
`build-tools;34.0.0` and `platforms;android-34`, runs `kiosk/build.sh`, and uploads
`kiosk/build/frame.apk` as the artifact `frame-apk` (retained 14 days). The same workflow also runs
the OpenWiki publication guards and the dashboard tests/builds.

### Install

```bash
adb install -r kiosk/build/frame.apk
```

### Manifest and the Home role

The manifest declares the activity with `singleTask`, `stateNotNeeded`, `adjustPan` soft input and
a `configChanges` list covering orientation, density and keyboard, so configuration changes never
recreate the activity. Its single intent filter is `MAIN` with the `LAUNCHER`, `HOME` and `DEFAULT`
categories: after `cmd package set-home-activity com.huntsyea.frame/.MainActivity` the frame boots
into it, and because it is a Home app `onBackPressed` is deliberately empty — Back has nowhere to
go.

### Boot and URL intake

The dashboard URL (including `?key=<DASHBOARD_KEY>`) is set once over ADB:

```bash
adb shell am start -n com.huntsyea.frame/.MainActivity -d '<url>'
```

`handleIntent` reads the intent's data URL, stores it in the `kiosk` SharedPreferences under `url`
so it survives reboots, and resets the load state: the pending retry is cancelled, `loadedOnce` is
cleared and the watchdog is restarted. `onCreate` then falls back to the saved `url` preference and
loads it; `onNewIntent` loads a newly sent URL immediately. With no URL anywhere, the app shows a
black page explaining the ADB command instead of an empty WebView. `handleIntent` also applies the
debug flag (see below) on every intent, including a re-delivered one.

### Surviving the 2008 clock and flaky Wi-Fi

Loading never gives up:

- `onReceivedError` (main frame only) and `onReceivedSslError` both schedule a retry after
  `RETRY_MS` (10 s). SSL errors are **cancelled, never bypassed**: the app logs the device time,
  waits for the clock to sync and tries again.
- A watchdog reloads every `WATCHDOG_MS` (30 s) until a page has finished loading once.
  `onPageFinished` only counts a real page — it needs a non-empty title that doesn't start with
  "Webpage", because WebView's built-in error page also "finishes". A counted load sets
  `loadedOnce` and cancels the pending retry.

```mermaid
stateDiagram-v2
    [*] --> Loading: intent URL or saved URL
    Loading --> Loaded: onPageFinished with a real title
    Loading --> RetryWait: main-frame error or SSL error
    RetryWait --> Loading: retry after 10 s
    Loading --> Loading: watchdog reload every 30 s while not loadedOnce
    Loading --> RendererRestart: renderer process dies
    Loaded --> RendererRestart: renderer process dies
    RendererRestart --> Loading: fresh WebView after 3 s, loadedOnce reset
```

How the kiosk gets from power-on to a loaded dashboard, and the three ways it loops back to
loading.

The web page has its own second line of defence: `dashboard/index.html` shows a "Starting…"
placeholder and reloads itself after 10 s unless `window.__booted` is set or an error was shown (see
[app shell](../frontend/app-shell-state-and-polling.md)).

### Renderer death recovery

On the ~1 GB frame the WebView renderer process can die (for example running out of memory),
leaving the page blank. `onRenderProcessGone` returns `true` (handling the event instead of letting
Android 8+ kill the app) and, if the dead view is the current one, posts `restartRenderer` after
`RENDERER_RESTART_MS` (3 s). The restart creates a brand-new WebView with the same settings, client
and bridge, swaps it into the content view, destroys the dead one, clears `loadedOnce` and any
pending retry, and reloads the dashboard. The short delay lets memory settle; the new WebView is
needed because a WebView whose renderer died cannot be reused. This behaviour is version 1.4, added
after a blank screen on 2026-10-25 — per `docs/frame.md` it is built but not yet installed on the
frame, so the deployed kiosk (1.3) still goes blank in that situation.

### WebView settings

JavaScript and DOM storage are on (the dashboard keeps its key, settings and last-good data in
localStorage). Wide viewport and overview mode are on so `<meta name="viewport"
content="width=1280">` is honoured, zoom is off, `shouldOverrideUrlLoading` returns `false` so links
stay inside the kiosk, `FLAG_KEEP_SCREEN_ON` keeps the screen awake, and the background is black.
Mixed content is always allowed because the https dashboard talks to Home Assistant on the LAN over
plain `http`/`ws://` (see
[Home Assistant](../integrations/home-assistant-music-and-speech.md)). Immersive sticky mode hides
the system bars whenever the window regains focus.

### The JavaScript bridge (`window.FrameKiosk`)

The only JavaScript interface the kiosk adds is the inner class `Bridge`, registered as
`window.FrameKiosk` on the WebView. It exists only inside the kiosk app — in a desktop browser
`window.FrameKiosk` is `undefined`, which is how the web app knows a feature is frame-only.

| Method | What it does |
| --- | --- |
| `setBrightness(level: number)` | Saves the float in the `kiosk` SharedPreferences under `brightness`, then applies it to the window on the UI thread. |
| `getBrightness(): number` | Returns the saved float, or `-1` when nothing has been saved. |

Brightness is a window brightness override, so it is clamped to 0.02–1 and only applies while the
kiosk is in front; a negative value (such as `-1`) clears the override so the display follows
Android's own setting. Because the value lives in SharedPreferences, `onCreate` re-applies it before
the page has loaded, at every start. The web app's Settings sheet (`Settings.svelte`) reads
`getBrightness()` on open, treats a negative value as 100 %, shows a 5–100 % slider in 5 % steps and
calls `setBrightness(percent / 100)`; the whole row is rendered only when `window.FrameKiosk` exists.
See [app shell and state](../frontend/app-shell-state-and-polling.md) for where the rest of the
settings live.

### Debugging and the escape hatch

`handleIntent` calls `WebView.setWebContentsDebuggingEnabled(...)` with the intent's `debug` boolean
extra, so remote debugging (`chrome://inspect`) is on only while the activity is launched with
`--ez debug true`; any normal launch turns it off again.

Holding two fingers still on the screen for `ESCAPE_HOLD_MS` (2 s) opens an alert titled "Frame"
with "Reload dashboard" (the WebView's `reload()`) and "Android settings"
(`Settings.ACTION_SETTINGS`). Movement of more than `ESCAPE_SLOP_PX` (60 px) or lifting a finger
cancels it, and `dispatchTouchEvent` always calls `super`, so every touch still reaches the page.
Logcat tag `FrameKiosk` at info/warn records loads, retries, SSL errors and renderer restarts.

## Device change log and undo commands

Every change made to the frame — the vendor OTA and Rockchip updaters disabled, Frameo disabled, the
kiosk installed and set as the Home activity — is recorded in
[`docs/frame.md`](../../docs/frame.md) with the exact command, the undo command and the date.
Nothing under `/system` or any flash partition was written, and no backup was taken (owner's
choice). Read that file before changing anything on the device; it is updated whenever the frame
changes, and this page deliberately does not mirror it.

## Day-to-day ops

- **Dashboard:** `https://photo-frame-dashboard.<your-subdomain>.workers.dev/?key=<DASHBOARD_KEY>`
  (key in `dashboard/.prod.vars`, gitignored).
- **Change the URL:** `adb shell am start -n com.huntsyea.frame/.MainActivity -d '<url>'`
  (remembered across reboots).
- **Reload after a deploy:** Settings → Reload in the web app, or hold two fingers for 2 s and
  choose "Reload dashboard". Cloudflare can take ~30 s to serve a new version everywhere, so an
  early reload may still get the old one.
- **Logs:** `adb logcat -s FrameKiosk` shows loads, retries, SSL/network errors and renderer
  restarts.
- **Remote debugging:** launch with `--ez debug true`; any normal launch disables it.
- **Brightness:** Settings → Brightness calls `window.FrameKiosk.setBrightness(0.05–1)`; the kiosk
  saves it and applies it at start. `setBrightness(-1)` hands control back to Android.
- **Demo mode (Settings):** sample calendar and lists, no photos; ticks and additions stay on the
  frame and never reach Todoist.

## Security warning

The frame is root-accessible to any app with no prompt. The Home Assistant long-lived token is
stored in the frame's localStorage (`frame-ha-token`) and pushed over ADB/DevTools from the
gitignored `dashboard/.frame.vars`; it is not in the deployed site or in Cloudflare. The current
token belongs to an admin HA account (owner's choice). Recommended: create a dedicated, limited
"Kitchen Frame" user, put its token in `.frame.vars`, push it to the frame, and delete the old admin
token in HA (Profile → Security). Keep the token secret and treat the frame as a trusted device.

## Operating rules

- Prefer verifying UI changes in a headless browser at 1280×720 over scripted taps on the frame,
  which may be in use (see [tests and verification](../testing/tests-and-verification.md)).
- Don't reboot or power-cycle the frame without asking its owner.
- New web builds reach the frame on its next page load (Settings → Reload); kiosk changes need a
  rebuilt APK installed over USB. See
  [build and deploy](../operations/build-deploy-and-configuration.md).
