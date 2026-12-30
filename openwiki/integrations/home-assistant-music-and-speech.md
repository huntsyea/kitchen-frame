---
type: integration
title: "Home Assistant: music and speech"
description: How the photo frame connects directly to Home Assistant on the LAN over its WebSocket API to list Music Assistant speakers, show now playing, control music, and read agent messages aloud with text-to-speech.
tags: [home-assistant, music-assistant, websocket, tts, music, lan]
sources:
  - id: openwiki-source-262fee19998c22821ad4184a
    resource: repo://dashboard/src/App.svelte
  - id: openwiki-source-81e5843e3f05d867bcedaa39
    resource: repo://dashboard/src/components/NowPlaying.svelte
  - id: openwiki-source-ca659ddfa04bafbd6bb2161a
    resource: repo://dashboard/src/components/Settings.svelte
  - id: openwiki-source-81909880e1b8359442697bb1
    resource: repo://dashboard/src/lib/ha.svelte.js
  - id: openwiki-source-2eadf69dd6a3da7f4e78dd11
    resource: repo://dashboard/src/platform/tv/config.js
  - id: openwiki-source-1e200d147501eda6f92dad13
    resource: repo://dashboard/src/platform/tv/lifecycle.svelte.js
  - id: openwiki-source-3d6f161fa50a397e804302b6
    resource: repo://dashboard/src/views/Music.svelte
  - id: openwiki-source-28fc9369ef5fcb7aea5d2dcd
    resource: repo://docs/frame.md
  - id: openwiki-source-c9b448ffc3cf67e022757775
    resource: repo://tizen/build.mjs
  - id: openwiki-source-008bdd18057c2cf32c921090
    resource: repo://tizen/tv.vars.example
generated: { by: "openwiki/0.7.2", at: "2026-12-29T18:01:38.058Z" }
verified:
  - by: openwiki/0.7.2
    at: 2026-12-29T18:01:38.058Z
---

# Home Assistant: music and speech

The Music tab, the Home/Ambient now-playing indicator, and spoken agent messages all talk straight to Home Assistant on the home network. Unlike the rest of the dashboard, this path does not use the Cloudflare Worker; the frame opens a WebSocket to HA itself.

## Why direct, and where the credentials live

Home Assistant's REST API rejects cross-origin requests from the dashboard's https origin, but its WebSocket API accepts them, so `dashboard/src/lib/ha.svelte.js` uses only the WebSocket. The https page reaching a plain `ws://` LAN address works because the kiosk sets `MIXED_CONTENT_ALWAYS_ALLOW` (see [Frameo frame notes](../../docs/frame.md) and [Kiosk app and frame](../device/kiosk-app-and-frame.md)).

Bypassing the Worker is exactly what makes this integration the one place where a third-party secret cannot be kept server-side: the Worker never sees HA traffic, so the URL and long-lived token have to be present in the browser. They are stored only in the frame's localStorage as `frame-ha-url` and `frame-ha-token`. On the Android frame they are pushed over ADB or Chrome remote debugging from `dashboard/.frame.vars`, which is gitignored; they never appear in the deployed site, the repository, or Cloudflare. The same trade-off is recorded in [Build, deploy and configuration](../operations/build-deploy-and-configuration.md): HA credentials are deliberately not Worker secrets.

`haConfigured()` is false if either value is missing. `App.svelte` then omits the Music tab from the tab bar, `connectHA()` leaves `ha.status` at `off`, and nothing else breaks — no speaker list, no now-playing card, no speech. Every other tab keeps working purely from the Worker.

`docs/frame.md` notes that the current token belongs to an admin HA user and recommends replacing it with a non-admin "Kitchen Frame" user, because the rooted frame lets any app on it read localStorage.

## WebSocket connection (`ha.svelte.js`)

`connectHA()` opens `<ha-url>/api/websocket` (the stored `http(s)` base rewritten to `ws(s)`; a socket that is already open or connecting is left alone). On `auth_required` it sends the stored token; on `auth_ok` it resets the retry timer, clears errors, and calls `subscribe()`. If HA answers `auth_invalid`, `ha.status` becomes `error` with the message "Home Assistant rejected the frame’s token" and the socket is closed without reconnecting, so a bad token does not hammer HA. On any other close, `connectHA()` rejects all pending requests and schedules an exponential backoff retry from 1 s up to 30 s.

`send(msg)` assigns an incrementing id, stashes a pending promise, and writes the message to the open socket; when a matching `result` arrives the promise resolves or rejects. A disconnect rejects every pending request. `callService(domain, service, data, target)` is the single helper for HA actions.

`subscribe()` does one `get_states` call, collects all `tts.*` entities into `ha.tts`, gathers the ids of every `media_player.*`, clears the local entity cache, and asks HA to `subscribe_entities` for only those media-player ids (with no media players it just empties `ha.players`). From then on HA pushes compact diffs: `applyDiff()` treats `a` as added/full, `c` as changed (with `+` for new values and `-` listing removed attribute keys), and `r` as removed. Each update ends in `publish()`.

`publish()` builds `ha.players`: unavailable players are dropped; when at least one Music Assistant player exists, only MA speakers are kept so TVs and duplicate entities don't clutter the list. A Music Assistant player is detected by attributes starting with `mass_` or `app_id: music_assistant`. Duplicate `friendly_name` values get a room suffix derived from the entity id (`hunter_s_bedroom` → "Hunter's Bedroom"); the list is sorted so playing speakers come first, then alphabetically by label.

## Music tab (`views/Music.svelte`)

The view is a pure function of HA state: it renders an empty sheet while `ha.status` is `off` ("Music isn’t set up on this frame yet."), an error sheet when the status is `error`, and a "Connecting to Home Assistant…" / "No speakers found in Home Assistant." message until `ha.players` yields a player.

The tab resolves a `player` in this order: the previously chosen speaker stored in `frame-music-player`, otherwise the speaker that is currently playing, otherwise the first available speaker. The chosen speaker can be switched from the horizontal speaker row.

The now-playing card shows artwork (`entity_picture`, made absolute with `haUrl()` against the HA base URL), title, artist, and album. A progress bar is extrapolated from `media_position` and `media_position_updated_at`; a one-second timer advances the bar only while the selected player is `playing` and has a known position.

Transport controls are previous, play/pause, and next through the standard `media_player` services; any service error surfaces as a line under the controls. Volume follows HA's `volume_level` unless the slider is being dragged, and while dragging `volume_set` is sent at most once every 250 ms using a small timer that also catches the final value.

When music is playing on another Music Assistant speaker while the selected player is not playing, a "Play here" button appears and calls Music Assistant's `transfer_queue` service with the other speaker as `source_player`, moving the queue to the selected speaker.

## Now playing card and hold logic (`nowPlaying()`)

`nowPlaying()` returns the speaker currently playing something with a title. With `hold: true` (used on the Home screen), it keeps returning the last speaker that played after a pause — even across page reloads, because the held entity id and last-played timestamp are saved in `frame-np-held` and `frame-np-at`. The hold ends when another speaker starts playing, the held track disappears, or 30 minutes have passed since it last played. Some speakers report `idle` rather than `paused` soon after pausing, so the hold deliberately accepts both states. Home passes the clock value in as `now` so each minute tick re-evaluates the timeout.

The clock/Ambient screen uses `nowPlaying()` without `hold`; its music line disappears as soon as nothing is playing. `components/NowPlaying.svelte` renders the held or live card: clicking the card switches to the Music tab; the play/pause button on the right toggles the speaker without leaving Home.

## Speech (`announce()` and read-aloud)

`announce(text, entity_id)` in `ha.svelte.js` calls HA's `tts.speak` service with `cache: false`. It prefers the local Piper engine (`tts.piper`) if present; otherwise it uses the first TTS entity it found, and rejects when HA exposes none. Music Assistant speakers pause music for the announcement and resume afterwards.

The read-aloud wiring is in `dashboard/src/lib/state.svelte.js`. `announceNew()` speaks each new agent message once, building the text "Message from <from>. <title>. <body>" and truncating to 400 characters. It is skipped in demo mode, when HA is not connected, during quiet hours (22:00–07:00 frame time), when read-aloud is off, when the message has `speak: false`, or when the message is older than 10 minutes so a late reconnect does not read stale news. Each message id is marked announced before the call and released only if `announce()` fails; the last 100 announced ids are persisted in `frame-announced` so a message is never read twice. On first run with no stored list, messages already on the frame are treated as announced.

`announceTarget()` picks the speaker: if Settings → Read messages aloud is off it returns null. Otherwise it returns the speaker chosen in Settings (default `media_player.kitchen_mini`, stored in `frame-announce`) if HA still has it, or the first available Music Assistant speaker as a fallback. The Settings row only renders when HA is configured and such a speaker exists. The rules that decide when a message is shown versus spoken are documented on [Agent messages](../features/agent-messages.md).

## TV build: optional HA settings (`platform/tv/config.js`)

The packaged Samsung TV app has no URL to carry `?key=` or a way to type HA credentials, so `tizen/build.mjs` reads optional `HA_URL` and `HA_TOKEN` from the gitignored `tizen/.tv.vars` and writes `haUrl`/`haToken` into the packaged `frame-config.js` (only when both are present). `platform/tv/config.js` runs before any app module and copies them into the same localStorage keys the frame uses, `frame-ha-url` and `frame-ha-token`, so the rest of the app needs no TV-specific HA code.

Because `haConfigured()` is the single gate, a TV package built without `HA_URL`/`HA_TOKEN` has no Music tab at all — the same degradation as an unconfigured frame — and `restoreTab()` in the TV lifecycle refuses to restore a `music` tab without `frame-ha-token`. Read-aloud on the TV defaults to off regardless (`frame-announce` is set to `off` unless already chosen), since the kitchen frame already announces each message. See [TV app runtime and remote](../platform/tv/tv-app-runtime-and-remote.md).

Adding HA to a keyed TV package also widens its `config.xml` allow-list: `tizen/build.mjs` adds the HA origin and its `ws`/`wss` form to `<access>`, `connect-src` and `img-src` (artwork), so the packaged app may reach Home Assistant and nothing else.

There are no automated tests for this integration: the dashboard's only test suite is `node --test worker/*.test.js`, which covers the Worker, and `ha.svelte.js` has no test files. Verification is manual on the frame and TV (see `tizen/DEVICE-CHECKS.md`).
