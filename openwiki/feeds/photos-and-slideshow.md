---
type: data-pipeline
title: Photos and idle slideshow
description: How photos from an iCloud shared album reach the frame's idle clock screen - anonymous CloudKit listing, a KV-cached album list and image cache proxied through the Worker, one-time resizing, and the frame's preloaded, paired slideshow with its idle/wake lifecycle and TV memory limits.
tags: [photos, icloud, cloudkit, kv, slideshow, images-binding, idle]
verified:
  - by: openwiki/0.7.2
    at: 2026-12-29T18:01:38.058Z
sources:
  - id: openwiki-source-262fee19998c22821ad4184a
    resource: repo://dashboard/src/App.svelte
  - id: openwiki-source-ca659ddfa04bafbd6bb2161a
    resource: repo://dashboard/src/components/Settings.svelte
  - id: openwiki-source-34e00111e7d20c4cdac2b34c
    resource: repo://dashboard/src/lib/slides.js
  - id: openwiki-source-3a4039a222339b2ae26827c1
    resource: repo://dashboard/src/lib/state.svelte.js
  - id: openwiki-source-1e200d147501eda6f92dad13
    resource: repo://dashboard/src/platform/tv/lifecycle.svelte.js
  - id: openwiki-source-ecaa1558635a0557e07091ed
    resource: repo://dashboard/src/platform/tv/main.js
  - id: openwiki-source-17ad239d545ae4a626b97cb0
    resource: repo://dashboard/src/platform/tv/remote.js
  - id: openwiki-source-0709ad466b2ea97742fcdea4
    resource: repo://dashboard/src/views/Ambient.svelte
  - id: openwiki-source-47e567cb98956edcb53bcbd3
    resource: repo://dashboard/worker/api.test.js
  - id: openwiki-source-93f607093c26733ac1476b93
    resource: repo://dashboard/worker/images.js
  - id: openwiki-source-761c8b9c5f5e1234a74d94a4
    resource: repo://dashboard/worker/index.js
  - id: openwiki-source-272749880eb665924bb98bdd
    resource: repo://dashboard/worker/photos.js
  - id: openwiki-source-80cb96fea39761ea7e25c13f
    resource: repo://tizen/README.md
generated: { by: "openwiki/0.7.2", at: "2026-12-29T18:01:38.058Z" }
---

# Photos and idle slideshow

After a few minutes untouched (or when the play button is tapped), the dashboard switches to a StandBy-style clock screen with the family's iCloud shared album as a slideshow behind it.

```text
frame ── GET /api/photos ──────────► Worker ─ KV "photos" (album list, signed Apple URLs)
      ── GET /api/photos/:id?key= ─► Worker ─ KV "photo:<id>" ─(miss)─► iCloud ─► resize ─► KV
```

## Why everything goes through the Worker

The frame's Android 8.1 trust store lacks DigiCert Global Root G2, so it cannot fetch from Apple's photo servers. The Worker lists the album and passes every image through, and Apple URLs never reach the frame: `listPhotos` returns only ids, widths, heights, and dates.

## Listing the album (`dashboard/worker/photos.js`)

`ALBUM_URL` (a Wrangler secret) is a `photos.icloud.com/shared/album/<token>` link with "Public Website" enabled. `fetchAlbum` reproduces the same anonymous CloudKit calls the public album web page makes:

1. POST to `ckdatabasews.icloud.com/database/1/com.apple.photos.cloud/production/public/records/resolve` with the share token. Apple returns a record containing `anonymousPublicAccess` — a short-lived `publicAccessAuthToken` and the `databasePartition` that hosts the shared zone.
2. POST to the partition's `/shared/records/query` with `recordType: 'CPLAssetAndMasterByAssetDateWithoutHiddenOrDeleted'`, `filterBy: [{ fieldName: 'direction', comparator: 'EQUALS', fieldValue: { value: 'DESCENDING', type: 'STRING' } }]`, the share's `zoneID`, and `resultsLimit: 200`. The endpoint pages through `continuationMarker`s until exhausted.
3. Records come back as interleaved `CPLAsset` and `CPLMaster` rows. `toPhotos` joins each asset to its master via `masterRef`, then picks one JPEG in priority order:
   - the asset's own `resJPEGMed` (the edited/rendered version),
   - the master's `resJPEGMed`,
   - the master's `resOriginal`, but only if it is a JPEG and its larger dimension is at most 2560 px.
   Videos and HEIC-only originals are dropped.
4. Each chosen photo gets an id of `recordName + '-' + fingerprint[0..12]`, so editing a photo changes its fingerprint and therefore its URL, making image URLs immutable. The list is capped at 500 photos.

This is not a documented Apple API and may change without notice.

`getAlbum` stores `{ fetched, photos }` under KV key `photos` for 30 minutes. When the cached copy is older, a request receives the stale list immediately and a background relist refreshes KV (`ctx.waitUntil`), with only one relist per isolate at a time (`relisting`). When forced or when there is no cached copy and listing fails, the Worker returns the last good list with an `error` attached; if there is no cached copy at all, it throws. `/api/photos` answers `{ photos: [], error: 'Add ALBUM_URL to show photos' }` when the secret is missing, so an unconfigured Worker degrades to a clock screen with no photos instead of failing.

## Serving images

`GET /api/photos/:id` (`photoResponse`):

1. Returns bytes from KV `photo:<id>` if present, marking the response `X-Photo-Source: kv`.
2. Otherwise looks the id up in the current album list and fetches its signed Apple URL. If that fails (expired link or a brand-new photo not yet in the cached list), it force-relists the album once and retries. Still failing → HTTP 404.
3. Resizes once through the Cloudflare Images binding (`env.IMAGES`) via `worker/images.js`'s `shrink`: 1920 px wide for landscapes, 960 px for portraits (because two portraits are shown side by side). Only originals larger than 250 KB are transformed; if the binding is missing, the image is already small, or resizing does not reduce size, the original bytes are kept.
4. Stores the bytes in KV with a 30-day TTL and responds `X-Photo-Source: icloud` plus `Cache-Control: private, max-age=604800, immutable`. Because ids include the fingerprint, a given URL never changes content, so the frame can cache the image in its own HTTP cache for a week.

`<img>` cannot send Authorization headers, so image URLs carry the frame key as `?key=` via `withKey()` in `src/lib/api.js`. `authorized()` in `worker/index.js` accepts the key in the query string only for image routes. See [routing and auth](../worker/routing-auth-and-caching.md).

## On the frame

### Idle detection and waking

The clock screen is driven by one flag, `ui.idle`. `rearmIdle()` in `src/lib/state.svelte.js` starts a timer for `ui.idleMinutes` (Settings → "Clock screen after", default 5 minutes; `0` means never); the timer is rearmed by every `pointerdown` and `keydown` and by changing the setting in Settings. When it fires it sets `ui.idle = true`, resets the tab to `home`, closes Settings, and calls `loadPhotos()` so a fresh slide list is available immediately. The play button in the header (`startSlideshow()`) does the same synchronously.

`exitIdle()` clears `ui.idle` and reloads the current list. It is called by a tap anywhere on the clock screen — the whole screen is a `<button>` — and, on the TV, by any remote key while idle (`dashboard/src/platform/tv/remote.js` gives keys to a covering message first). See [app shell, state and polling](../frontend/app-shell-state-and-polling.md) and, for the TV shell, [the TV app notes](../../tizen/README.md).

A platform shell can also hide the app: `pause()` sets `ui.hidden`, clears the idle timer and closes the message socket, and `resume()` restores the screen and catches up. `every()` in `state.svelte.js` skips its work while `ui.hidden` is set, so nothing polls in the background.

### Loading the list

`loadPhotos()` runs once at startup (so the next slide can be prepared), then every 5 minutes only while the clock screen is up and photos would be visible — the poller's guard is `photosOnce || (ui.idle && photosVisible())`. It is also called when the frame enters idle, when the play button is tapped, and on `resume()` when idle and photos are visible. Results go through `changed('photos', items)`, so an unchanged album does not touch state or localStorage. In demo mode it always sets the list to empty, so family photos are never shown.

`photosVisible()` is `ui.theme !== 'dark' || ui.nightPhotos`: photos are always shown by day, and after sunset only if Settings → Photos at night is set to "Dimmed" rather than "Off". The setting is persisted in localStorage as `frame-night-photos` (default on).

### Queue and preloading (`src/lib/slides.js`)

Because the frame's Wi-Fi can take seconds per photo, the next slide is always downloaded and decoded before it is needed:

- `noteAlbum(items)` runs whenever the album list changes. New photos (ids not seen before) move to the front of the queue; photos removed from the album are dropped from the queue.
- `pick()` takes the first photo from the queue. If the queue is empty it shuffles the full album. A landscape (`h <= w`) is shown alone. A portrait is paired with the next portrait in the queue; if none is queued, it scans the full album for another portrait. If no partner exists it shows the single portrait.
- `prepare()` does nothing while a slide is already ready, a preload is in flight, or the album is empty. Otherwise it picks the next slide, creates `Image` elements with signed URLs, and waits for `img.decode()`. Only one preload runs at a time; a failed photo is rejected and skipped, and the next `prepare()` call picks another.
- `takeSlide()` returns the prepared slide and immediately starts preparing the next one. If nothing is ready, it waits for `prepare()` first.

`App.svelte` keeps this pipeline warm: an effect calls `noteAlbum(photos.items)` whenever the list changes, and starts `prepare()` once 15 seconds have passed since boot (`warm`), the frame is not in demo mode, and photos would be visible. This gives the first dashboard screen priority on the slow Wi-Fi while still making the slideshow appear instantly.

```mermaid
sequenceDiagram
    participant State as state.svelte.js
    participant App as App.svelte
    participant Slides as lib/slides.js
    participant Ambient as Ambient.svelte
    participant Api as Worker /api/photos
    State->>Api: GET /api/photos at boot and every 5 min while idle and visible
    Api-->>State: ids, widths, heights, dates
    App->>Slides: noteAlbum(items) on every change
    App->>Slides: prepare() once warm and photos visible
    Slides->>Api: img src GET /api/photos/:id for the next slide
    Ambient->>Slides: takeSlide() on idle entry and every 30 s
    Slides-->>Ambient: a decoded slide
    Slides->>Slides: prepare() the following slide
```

The slideshow data flow: the list is polled while it is needed, the next slide is decoded before it is shown, and each slide taken triggers the preload of the one after.

### Decoded-size limit and layer cap

`slides.js` exports `limits = { maxPixels: Infinity }`, the decoded width × height budget a photo may not exceed. `prepare()` checks it after `img.decode()` and rejects anything larger, so the photo is skipped rather than shown.

The frame keeps `Infinity`; the TV build lowers it (`dashboard/src/platform/tv/main.js` sets `limits.maxPixels = 3.2e6`). Slideshow photos are stored by the Worker at 1920 px wide, but the image cache can still hold an older, never-resized full-size original — a 12 MP photo costs roughly 48 MB decoded, far beyond what the TV's web engine handles comfortably. Skipping those keeps the TV from running out of memory and still shows the rest of the album.

The DOM is bounded in the same spirit: `Ambient` keeps at most two slide layers (the one showing and the one fading in over it) and `slides.js` holds at most one ready slide plus one preload in flight, so at most two slides are on screen and one is decoded ahead. The TV's own notes record this bound in [the TV README](../../tizen/README.md).

### The clock screen (`src/views/Ambient.svelte`)

When `ui.idle` is set, `App.svelte` unmounts the dashboard views and renders `Ambient`: clock and date in the Settings clock colour, weather, the next event, and now playing. Slides advance every 30 seconds (`SLIDE_MS`) with a 1.2-second cross-fade (`FADE_MS`), keeping at most two layers in the DOM: `advance()` appends a layer keyed by a serial, flips it to `shown` after two animation frames (so the opacity transition actually runs), and drops the older layer 100 ms after the fade ends. The slide layer holds one landscape image or two portrait images with a small gap.

`showPhotos` is true only when there are photos, `photosVisible()` is true, no agent message is covering the screen (`covered`), and the TV app is not in the background (`ui.hidden`). When it is false the effect clears `layers` and returns without starting the interval — the images are released and the interval stops — leaving just the clock text on a black background. At night (`ui.theme === 'dark'`) the clock-screen text is dimmed to 70 % opacity and the photo layer to 45 %, so the kitchen is not lit up; with Settings → Photos at night off, `photosVisible()` is false after sunset and the slideshow clears entirely.

A covering agent message also pauses the slideshow; see [agent messages](../features/agent-messages.md).

## Tests

`worker/api.test.js` covers anonymous album resolution, preferring edited versions, skipping videos, that the list payload carries no Apple `url`, accepting the key in the query string for images (and refusing it without), reusing the KV image cache on a second request, and serving the album list from KV inside the cache window. A second test checks the choice between small JPEG originals, large originals, and HEIC originals. There is no automated test for the slideshow code itself — the queue, preloading and pixel budget are exercised by the browser and TV runs. See [Tests](../testing/tests-and-verification.md).
