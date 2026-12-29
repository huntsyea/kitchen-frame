---
type: feature
title: Agent messages (live push)
description: How AI agents post full-screen messages to the frame and how they arrive in about 0.1 s through a hibernating Cloudflare Durable Object (MessageRoom) and a WebSocket, including the socket lifecycle, dismissal, expiry, fallback polling, read-aloud through Home Assistant, and the TV app's differences.
tags: [messages, durable-objects, websocket, hibernation, agents, tts]
sources:
  - id: openwiki-source-262fee19998c22821ad4184a
    resource: repo://dashboard/src/App.svelte
  - id: openwiki-source-1329da1fdff8c71f63c46974
    resource: repo://dashboard/src/components/Message.svelte
  - id: openwiki-source-ca659ddfa04bafbd6bb2161a
    resource: repo://dashboard/src/components/Settings.svelte
  - id: openwiki-source-136e4998beec00d02c60296f
    resource: repo://dashboard/src/lib/api.js
  - id: openwiki-source-3a4039a222339b2ae26827c1
    resource: repo://dashboard/src/lib/state.svelte.js
  - id: openwiki-source-2eadf69dd6a3da7f4e78dd11
    resource: repo://dashboard/src/platform/tv/config.js
  - id: openwiki-source-17ad239d545ae4a626b97cb0
    resource: repo://dashboard/src/platform/tv/remote.js
  - id: openwiki-source-0709ad466b2ea97742fcdea4
    resource: repo://dashboard/src/views/Ambient.svelte
  - id: openwiki-source-47e567cb98956edcb53bcbd3
    resource: repo://dashboard/worker/api.test.js
  - id: openwiki-source-761c8b9c5f5e1234a74d94a4
    resource: repo://dashboard/worker/index.js
  - id: openwiki-source-8db6682af62a097684283c37
    resource: repo://dashboard/worker/messages.js
  - id: openwiki-source-0d4db84e2b7fee7556be759e
    resource: repo://dashboard/wrangler.jsonc
  - id: openwiki-source-7d99c481b73bd57972b5f745
    resource: repo://docs/messages.md
  - id: openwiki-source-80cb96fea39761ea7e25c13f
    resource: repo://tizen/README.md
generated: { by: "openwiki/0.7.2", at: "2026-12-29T18:01:38.058Z" }
verified:
  - by: openwiki/0.7.2
    at: 2026-12-29T18:01:38.058Z
---

# Agent messages (live push)

Any AI agent or script holding `AGENT_TOKEN` can put a message on the kitchen frame. It covers the
whole screen (dashboard or slideshow) until someone taps its X, and is normally read aloud on the
Kitchen Mini. Delivery is push-based: a message reaches the screen about 0.1 s after the POST.

```mermaid
sequenceDiagram
  participant Agent
  participant Worker
  participant Room as MessageRoom Durable Object
  participant Frame
  Agent->>Worker: POST /api/messages with AGENT_TOKEN
  Worker->>Room: /post
  Room->>Room: validate, append, save list
  Room-->>Frame: WebSocket list push
  Frame->>Frame: showMessages and announceNew
  Frame->>Worker: POST /api/messages/id/dismiss with frame key
  Worker->>Room: /dismiss/id
  Room-->>Frame: WebSocket shorter list push
```

*The end-to-end flow: agent POST, room write, push to every open socket, and dismissal round trip.*

The human-facing contract for agents (curl example, fields, tokens, timing, cost, demo and read-aloud
caveats) is [`docs/messages.md`](../../docs/messages.md).

## Server: the MessageRoom Durable Object

`dashboard/worker/messages.js` defines `MessageRoom`, bound as `MESSAGES` with a SQLite-backed
migration in `wrangler.jsonc` (see [build and configuration](../operations/build-deploy-and-configuration.md)).
There is exactly one instance, named `frame`, obtained through `room(env)`; because every request
goes through that instance, the list is strongly consistent (KV, used before, cached reads for
30–60 s, which made fast polling pointless).

The Worker (`worker/index.js`) only authenticates and forwards; the room speaks a tiny internal
HTTP protocol:

| Public route | Auth | Room path |
| --- | --- | --- |
| `POST /api/messages` | `Authorization: Bearer <AGENT_TOKEN>` | `/post` |
| `GET /api/messages` | frame key | `/list` |
| `GET /api/messages/live` | frame key in `?key=` (WebSockets can't send headers) | `/live` (upgrade) |
| `POST /api/messages/:id/dismiss` | frame key | `/dismiss/:id` |

The agent token opens only the POST route (and recipe saving); it cannot read anything. See
[routing and auth](../worker/routing-auth-and-caching.md).

### Posting and limits

`post()` validates the JSON body: `title` ≤120 chars and/or `body` ≤2,000 (line breaks normalised
and kept), optional `from` ≤60, `ttl_minutes` (capped at 7 days), and `speak: false` to stay
silent. At most 20 undismissed messages may wait (`429` beyond that). Responses: `201 {id}`,
`400` for empty/invalid input, `401` for a wrong token.

### Storage, push and expiry

`save(list)` is the single write path: it stores the list in Durable Object storage, sends the
whole list as `{"messages":[…]}` to every hibernated socket from `ctx.getWebSockets()`, and sets
an alarm for the earliest `expires` (or deletes the alarm when none expire). `alarm()` simply
re-saves the list without expired entries, which also pushes the removal. `load()` filters
expired messages on every read, so an expired message never shows even if an alarm is late.

### Hibernation

The room is designed to stay asleep:

- Sockets are accepted with `ctx.acceptWebSocket(server)` (hibernatable), not `server.accept()`.
- The constructor registers `setWebSocketAutoResponse('ping' → 'pong')` (guarded for runtimes
  without `WebSocketRequestResponsePair`), so the frame's keep-alive is answered by the runtime
  without waking the object or billing duration.
- There are no in-memory timers; time-based work uses storage alarms. `webSocketMessage`,
  `webSocketClose` and `webSocketError` are no-ops (the compatibility date auto-replies to close
  frames).

It wakes only to accept a connection, send the current list on connect, store a post or dismissal,
or run an expiry alarm.

## Frame: socket client, fallback and display

In `dashboard/src/lib/state.svelte.js`, `connectMessages()` owns one WebSocket per app instance:

- The URL comes from `socketUrl('/api/messages/live')`, which turns the API base into `ws(s)://`
  and appends `?key=`. If no Worker is configured (`window.FRAME_API === null`, the packaged TV app
  before Connect is used) `socketUrl()` throws; `connectMessages()` swallows it and returns, so no
  socket and no reconnect loop exist.
- On open it resets the backoff to 1 s and starts a 30 s ping timer; if nothing (not even a `pong`)
  arrived since the previous ping, it closes the socket as dead. Any frame other than `pong` is
  parsed and its `messages` list handed to `showMessages()`. The room sends the current list
  immediately on connect.
- On close it clears the ping timer, and if the socket had been up it does one HTTP `loadMessages()`
  to catch anything sent while it was closing. It then reconnects after `retryMs`, doubling to a
  cap of 60 s.
- `start()` schedules `loadMessages()` every minute only while `socketUp` is false, so a connected
  frame makes no message requests at all. While `ui.hidden` is set (the TV app in the background)
  the `every()` scheduler runs nothing, so no polling happens either.

```mermaid
stateDiagram-v2
  [*] --> Connecting
  Connecting --> Open: onopen resets backoff to 1 s
  Open --> Open: ping every 30 s, any frame sets alive
  Open --> Dead: no frame since last ping then close
  Dead --> Disconnected
  Open --> Disconnected: close event
  Disconnected --> Refreshing: one HTTP loadMessages if it had been up
  Refreshing --> Connecting: backoff 1 s doubling to 60 s
  Open --> Paused: pause closes and forgets the socket
  Paused --> Connecting: resume opens a socket and loads once
  Paused --> Paused: no reconnect and no polling
```

*The message socket lifecycle on the frame, including the platform pause/resume path.*

`showMessages()` drops ids dismissed locally (so a message doesn't flash back if a list arrives
just before the server processes the dismissal) and only replaces state when the list changed.
`dismissMessage()` hides the message locally at once and POSTs the dismissal; the room then pushes
the shorter list to every screen.

`components/Message.svelte` renders the oldest message as a full-screen `alertdialog` with sender,
time, "1 of N", title and body; its X calls `dismissMessage()`. `App.svelte` holds messages back
entirely in demo mode, and `Ambient.svelte` computes `covered` and pauses the slideshow (dropping
its layers, so the images are released) while a message covers the screen.

## Read-aloud

`announceNew()` speaks each new message once through Home Assistant (`announce()` →
`tts.speak`, Piper preferred; see [Home Assistant](../integrations/home-assistant-music-and-speech.md)):
"Message from <from>. <title>. <body>", truncated to 400 characters. It is skipped in demo mode,
when Settings → Read messages aloud is off, when Home Assistant isn't connected, during quiet
hours (22:00–07:00 frame local time), for `speak: false`, and for messages older than 10 minutes
(so a reconnect doesn't read old news). Announced ids are claimed before speaking, released if the
call fails, and persisted in localStorage (`frame-announced`, last 100). On the very first run,
messages already present are treated as announced.

The speaker comes from `announceTarget()`: the one chosen in Settings (initially
`media_player.kitchen_mini`, this household's speaker) if Home Assistant has it, otherwise the
first Music Assistant speaker, so read-aloud works on any setup without configuration. The
Settings row itself only renders when Home Assistant is configured and a speaker exists.

## TV app differences

The TV build runs the same app (`dashboard/src/platform/tv/main.js` mounts the same `App.svelte`),
so messages, dismissal and expiry work identically, but three things differ:

- **Read-aloud is off by default.** `platform/tv/config.js` runs before the app modules and, if
  `frame-announce` has never been written, stores `announce = off`. The reasoning is that the
  kitchen frame already speaks each message and two screens would say it twice. The TV can still
  enable read-aloud in Settings if the build was given its own Home Assistant URL and token.
- **The socket is closed while the app is in the background.** `platform/tv/lifecycle.svelte.js`
  calls `pause()` on `visibilitychange` when `document.hidden`; `pause()` sets `ui.hidden`, clears
  the idle timer and closes the socket after nulling the module's `socket` reference, so `onclose`
  returns early and does not schedule a reconnect. `resume()` reconnects, calls `loadMessages()`
  immediately, and catches up the other feeds, so a message posted while the TV app was hidden
  appears on return (subject to its `at`-based read-aloud freshness rule).
- **Remote control.** In `platform/tv/remote.js` the message cover is the top focus layer (below
  only the Connect panel). Back/Esc does not dismiss a message, because that would clear it on
  every screen; it moves focus to the close button instead. Play does not start the slideshow
  while a message covers the screen, any key other than focus movement doesn't wake the clock
  screen behind it, and an overflowing `.cover .body` becomes a scroll stop that Up/Down scroll
  through.

On a TV with no Worker configured, demo mode is switched on by default, and demo mode suppresses
messages anyway.

## Agent skill

`~/.agents/skills/kitchen-frame-message` (outside this repo) asks the user for title, message,
sender, read-aloud and expiry, previews, then POSTs with `$KITCHEN_FRAME_URL` and
`$KITCHEN_FRAME_TOKEN`. `docs/messages.md` is the in-repo contract for agents.

## Tests

`worker/api.test.js` runs the real `MessageRoom` behind a fake namespace and state (`fakeRoom()`):
token boundaries, validation and limits, dismissal, the 20-message cap, and a test that posting
and dismissing push to a connected socket, that a ttl sets an alarm (and dismissing clears it),
and that `/live` rejects a wrong key (401) and non-upgrade requests (426). See
[tests](../testing/tests-and-verification.md).
