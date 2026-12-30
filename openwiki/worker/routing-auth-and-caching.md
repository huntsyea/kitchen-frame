---
type: component
title: Worker routing, auth and caching
description: How the Cloudflare Worker entry point serves the page and static assets from the Vite build, splits DASHBOARD_KEY and AGENT_TOKEN authority, dispatches every /api route to a feed module or the MessageRoom Durable Object, sets cache headers, caches feed payloads in KV, and refreshes the calendar from a cron trigger.
tags: [cloudflare-workers, routing, auth, caching, api, durable-objects, kv]
verified:
  - by: openwiki/0.7.2
    at: 2026-12-29T18:01:38.058Z
sources:
  - id: openwiki-source-a735d7910a81a35570838e4c
    resource: repo://dashboard/public/_headers
  - id: openwiki-source-47e567cb98956edcb53bcbd3
    resource: repo://dashboard/worker/api.test.js
  - id: openwiki-source-761c8b9c5f5e1234a74d94a4
    resource: repo://dashboard/worker/index.js
  - id: openwiki-source-8db6682af62a097684283c37
    resource: repo://dashboard/worker/messages.js
  - id: openwiki-source-272749880eb665924bb98bdd
    resource: repo://dashboard/worker/photos.js
  - id: openwiki-source-3d87a5bdd7a2737ed75505a1
    resource: repo://dashboard/worker/recipes.js
  - id: openwiki-source-fd5601bf85cef5c591f92e95
    resource: repo://dashboard/worker/todoist.js
  - id: openwiki-source-cb5a2109e8a56015671f5cae
    resource: repo://dashboard/worker/weather.js
  - id: openwiki-source-0d4db84e2b7fee7556be759e
    resource: repo://dashboard/wrangler.jsonc
generated: { by: "openwiki/0.7.2", at: "2026-12-29T18:01:38.058Z" }
---

# Worker routing, auth and caching

`dashboard/worker/index.js` is the single entry point of the deployed Worker. It exports the
`fetch` handler (page, assets and API), the `scheduled` handler (calendar cron), and re-exports the
`MessageRoom` Durable Object class that `wrangler.jsonc` binds. Feature logic lives in sibling
modules; `index.js` only decides who may call, which module handles the route, and what cache
headers the answer carries.

## A request's path through the Worker

```mermaid
flowchart TD
  req["Incoming request"] --> isApi{"path starts with /api/"}
  isApi -->|no| assets["env.ASSETS.fetch (Vite build)"]
  assets --> isHtml{"response is text/html"}
  isHtml -->|yes| nostore["re-send with Cache-Control no-store"]
  isHtml -->|no| asIs["return the asset response unchanged"]
  isApi -->|yes| msgPost{"POST /api/messages"}
  msgPost -->|yes| agentOnly{"Bearer matches AGENT_TOKEN"}
  agentOnly -->|yes| toPost["MessageRoom /post"]
  agentOnly -->|no| unauthMsg["401 unauthorized"]
  msgPost -->|no| recipeAgent{"POST /api/recipes with the agent token"}
  recipeAgent -->|yes| saveRecipe["saveRecipe(env, body)"]
  recipeAgent -->|no| dash{"authorized(): bearer header, or ?key= on GET image and socket routes"}
  dash -->|no| unauth["401 unauthorized"]
  dash -->|yes| dispatch["route-specific handler"]
  dispatch --> jsonOk["json(): Cache-Control no-store by default"]
  dispatch -->|throws| fail["502 with the error message"]
```

*The order of checks in `fetch()`: assets first, then the two agent-only routes, then the frame key, then dispatch.*

## Page and static assets

Requests outside `/api/` go to the static asset binding (`ASSETS`, the Vite build).
`wrangler.jsonc` sets `run_worker_first` for `/` and `/index.html` so only those requests pass
through the Worker's logic: any HTML response is re-sent with `Cache-Control: no-store`, so the
frame always gets the latest page — and therefore the latest hashed bundle — on its next load.
Every other file is answered by the asset binding directly, and hashed files under `/assets/*` are
cached for a year as immutable by `dashboard/public/_headers`. See
[build and deploy](../operations/build-deploy-and-configuration.md).

## Credentials and the auth split

Two secrets authorize the API, and they are deliberately not interchangeable.

| Credential | Who holds it | Accepted |
| --- | --- | --- |
| `DASHBOARD_KEY` | the frame and the TV app (kept in `localStorage` after the first `?key=` load) | `Authorization: Bearer` on any `/api` route except `POST /api/messages`; or `?key=` on **GET** only for the routes an `<img>` or WebSocket cannot put in a header: `/api/photos/:id`, `/api/recipes/:id/image`, `/api/messages/live` |
| `AGENT_TOKEN` | AI agents (the kitchen-frame skills) | only `POST /api/messages` and `POST /api/recipes` — it can read nothing |
| none | | static assets |

The agent routes are evaluated *before* the frame key:

- `POST /api/messages` requires `Authorization: Bearer <AGENT_TOKEN>` and rejects everything else
  with `401`, including the frame key and requests where `AGENT_TOKEN` is unset.
- `POST /api/recipes` with the agent token calls `saveRecipe` directly; the frame reaches the same
  function after `authorized()`.
- Everything else falls through to `authorized()`, which accepts `Bearer <DASHBOARD_KEY>` or, on
  GET requests to the three `<img>`/WebSocket routes above, a matching `?key=` query parameter.
  Failure returns `401 {"error": "unauthorized"}`.

Consequences worth keeping in mind when changing this file: because the agent branch precedes
`authorized()`, an unset `DASHBOARD_KEY` (local development) disables the frame check but never
opens the agent routes, and the agent token is never accepted by any route it does not explicitly
name — it cannot read the calendar, lists, photos, saved recipes, the message list, or the message
WebSocket.

On the client side `dashboard/src/lib/api.js` reads `?key=` from the page URL once and stores it as
`frame-key`; `withKey()` and `socketUrl()` are what append `?key=` for images and the socket.
Rotating either secret is a `npx wrangler secret put` (see [agent messages](../features/agent-messages.md)
and `SECURITY.md`, which also warns that calendar links, Todoist tokens and album links are
effectively passwords).

## Route map

| Method | Route | Caller | Implements | Module |
| --- | --- | --- | --- | --- |
| `GET` | `/api/calendar` (`?refresh`) | frame | Merged iCal feeds; cron refreshes them in KV every 10 min | `calendar.js` |
| `GET` | `/api/weather` | frame | Open-Meteo current + 5-day | `weather.js` |
| `GET` | `/api/lists/:list` | frame | Todoist project tasks (`groceries` or `todo`) | `todoist.js` |
| `POST` | `/api/lists/:list` | frame | Add one item, or `items: [...]` for up to 40 | `todoist.js` |
| `POST` | `/api/lists/:list/:id/done` | frame | Complete an item | `todoist.js` |
| `GET` | `/api/photos` | frame | iCloud shared album photo list | `photos.js` |
| `GET` | `/api/photos/:id` | frame (as `<img src>`) | One photo, resized and proxied | `photos.js` |
| `GET` | `/api/messages` | frame | Pending messages, oldest first | `messages.js` (`MessageRoom`) |
| `GET` | `/api/messages/live` | frame (as WebSocket) | Live push of the message list | `messages.js` (`MessageRoom`) |
| `POST` | `/api/messages` | AI agent | Post a full-screen message | `messages.js` (`MessageRoom`) |
| `POST` | `/api/messages/:id/dismiss` | frame | Remove a message | `messages.js` (`MessageRoom`) |
| `GET` | `/api/recipes/explore` | frame | Browse or random TheMealDB recipes | `recipes.js` |
| `GET` | `/api/recipes` | frame | Saved recipes | `recipes.js` |
| `POST` | `/api/recipes` | frame or agent | Save a recipe | `recipes.js` |
| `DELETE` | `/api/recipes/:id` | frame | Remove a saved recipe | `recipes.js` |
| `GET` | `/api/recipes/:id/image` | frame (as `<img src>`) | Stored saved-recipe photo | `recipes.js` |

Dispatch is a sequence of literal path and regular-expression checks inside one `try` block, so the
first match wins; `/api/lists/:list` is additionally gated on the list name being a key of `LISTS`
and the list routes on an HTTP method, and anything unmatched falls through to
`404 {"error": "not found"}`. Optional features degrade gracefully when not configured: photos
return an empty list with "Add ALBUM_URL to show photos", lists return `503` "Add TODOIST_TOKEN to
connect Todoist", and weather returns an error object without coordinates.

## KV caching and per-feed refresh

One KV namespace, bound as `CALENDAR`, holds every cached payload in the Worker:

| Key | Feature | TTL / refresh rule |
| --- | --- | --- |
| `calendar` | Calendar | Cron every 10 min; writes only if events/errors changed or hourly heartbeat |
| `photos` | Photo album list (with Apple's signed links) | 30 min; stale copy served immediately, re-listed in background via `ctx.waitUntil` |
| `photo:<id>` | Photo bytes | 30 days (`expirationTtl`); sized once with the `IMAGES` binding and stored |
| `recipes` | Saved recipes (one JSON array) | No explicit TTL; rewritten on save/delete |
| `recipe-image:<id>` | Saved recipe photos | No explicit TTL; stored when the recipe is saved, deleted with it |

KV is the durable cache for feeds; it is not used for agent messages, which live in the Durable
Object (see below).

### Calendar

`refresh()` fetches every `CALENDAR_URLS` feed in parallel (split on whitespace or commas,
`webcal://` rewritten to `https://`), expands occurrences across a window of 40 days back and 70
days ahead, and merges them into one sorted event list. If a feed fails, that feed's last good
events from the stored copy are kept (matched by the feed's `cal` index), so a transient outage
doesn't blank the wall display. Holiday feeds (URLs matching `/holiday/i`) get `holiday: true` on
every event. Details of the parsing pipeline are in [the calendar feed](../feeds/calendar.md).

`updateCalendar()` writes KV only when the merged `events`/`errors` differ from the stored copy or
when the stored copy is over an hour old (`HEARTBEAT_MS`), so repeated cron runs with identical
feeds cost no writes while `updated` stays meaningful. `GET /api/calendar` returns the stored copy
immediately; if it is older than 75 minutes (`STALE_MS`) the request still answers from the copy and
uses `ctx.waitUntil` to refresh KV in the background for the next poll. A missing copy or `?refresh`
bypasses the cache and refreshes inline.

### Photos

`listPhotos` returns ids, dimensions and dates, never Apple URLs. The album list is cached under
`photos` for 30 minutes; when stale, the cached list is answered immediately and `getAlbum`
re-lists iCloud in the background (one re-list in flight per isolate). `photoResponse` serves each
image from `photo:<id>` after the first fetch, re-listing the album once if a signed link expired,
and sizes it once through the `IMAGES` binding. Individual-image responses carry
`private, max-age=604800, immutable` because the id embeds the image fingerprint and the bytes can't
change; the album list itself is answered with the default `no-store`, since its signed links and
membership do change. See [photos and slideshow](../feeds/photos-and-slideshow.md).

### Recipes

Saved recipes are one KV value (`recipes`). A saved recipe's photo is copied and resized into KV at
save time (`recipe-image:<id>`), so the frame never has to trust or fetch an external site; recipe
images are served with `private, max-age=604800, immutable`. TheMealDB upstream responses are
cached on the edge for a day via `cf: { cacheTtl: 86400, cacheEverything: true }`, while random
explore results are `no-store` in both directions.

## The message room Durable Object

Agent messages are the one piece of state that does not go through KV. `wrangler.jsonc` binds the
class `MessageRoom` as `MESSAGES` (SQLite-backed, migration `v1`), and `messages.js` exposes
`room(env)` = `env.MESSAGES.idFromName('frame')` — one instance named `frame`, so every request
sees the same list. The Worker only authenticates and forwards over the room's small internal HTTP
protocol:

| Public route | Auth | Forwarded room path |
| --- | --- | --- |
| `POST /api/messages` | `Bearer AGENT_TOKEN` | `/post` (raw request body forwarded) |
| `GET /api/messages` | frame key | `/list` |
| `GET /api/messages/live` | frame key in `?key=` | `/live`, with the frame's `Request` forwarded so the `Upgrade` header survives |
| `POST /api/messages/:id/dismiss` | frame key | `/dismiss/:id` |

The room stores the list in its own Durable Object storage under the key `messages`, sends the full
list to every socket in `ctx.getWebSockets()` on each write, and sets a storage alarm for the
earliest expiry. Sockets are accepted with `ctx.acceptWebSocket` and the constructor registers a
`ping` → `pong` auto-response, so idle connections are hibernated and cost nothing; `/live` answers
`426` unless the request is a WebSocket upgrade. Its responses are all `Cache-Control: no-store`.
Limits, expiry, dismissal and the frame's reconnect behaviour are documented in
[agent messages](../features/agent-messages.md).

## Responses, caching and errors

`json(body, status, cache)` is the one JSON response helper in `index.js` and defaults to
`Cache-Control: no-store`, because most data changes and the frame manages its own freshness.
Exceptions are deliberate and local to their route:

- `GET /api/recipes/explore` without `?random` is `private, max-age=86400`.
- `GET /api/photos/:id` and `GET /api/recipes/:id/image` are `private, max-age=604800, immutable`.
- The page HTML is `no-store`; hashed assets are `public, max-age=31536000, immutable`.

Upstream calls made by the Worker are edge-cached separately from the client-visible headers:
Open-Meteo with `cacheTtl: 600` (`weather.js`) and TheMealDB with
`cacheTtl: 86400, cacheEverything: true` (`recipes.js`), so the frame's polls do not reach the
third-party API each time.

Any exception inside the API block is logged with its path and returned as
`502 {"error": "<message>"}`; unknown routes return `404 {"error": "not found"}`.

## Cron

`wrangler.jsonc` registers `*/10 * * * *`, and `scheduled()` calls `updateCalendar` with the
stored copy and logs the cron expression with the event and error counts. This is the only
scheduled work in the Worker; the write-on-change/hourly-heartbeat rule means an unchanged
calendar produces no KV write at all.

## Tests

`dashboard/worker/api.test.js` imports the Worker's `fetch`/`scheduled` handlers and calls them
directly with fake `ASSETS`, KV, Durable Object and `fetch` bindings, so routing, auth and cache
semantics are covered without a Worker runtime. Key cases include:

- the dashboard key protects API routes while assets are public, and the agent token is restricted
  to messages and recipes and cannot read anything (not even the message list);
- a stale calendar copy is served immediately while the background refresh updates KV, and the
  cron writes only on change or after the hourly heartbeat;
- photo album and image caching hide Apple URLs and reuse stored KV bytes, and the `?key=` query
  form is accepted for image routes;
- recipe saving via agent or frame stores the image, de-duplicates by `ref`, and deletes the image
  with the recipe;
- message posts and dismissals push the new list live to connected sockets, set and clear the
  expiry alarm, and `/api/messages/live` needs both the key and a WebSocket upgrade.

The suite's structure and the neighbouring parser tests are described in
[tests and verification](../testing/tests-and-verification.md).
