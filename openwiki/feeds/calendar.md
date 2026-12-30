---
type: data-pipeline
title: Calendar feed
description: How multiple iCal feeds are fetched, prefiltered, expanded with ical.js, merged and stored in KV by the Worker cron, how failures are isolated per feed, and how the frame indexes the result by day for its Home, Week, Month and clock screens.
tags: [calendar, ical, ical.js, kv, cron, timezones]
sources:
  - id: openwiki-source-ca659ddfa04bafbd6bb2161a
    resource: repo://dashboard/src/components/Settings.svelte
  - id: openwiki-source-e12fdae11ea7713285efd699
    resource: repo://dashboard/src/lib/format.js
  - id: openwiki-source-3a4039a222339b2ae26827c1
    resource: repo://dashboard/src/lib/state.svelte.js
  - id: openwiki-source-2dc3fe6d8316a9b6f04164fb
    resource: repo://dashboard/src/views/Home.svelte
  - id: openwiki-source-51ad52cbd5c10d5789425706
    resource: repo://dashboard/src/views/Month.svelte
  - id: openwiki-source-b1a66f44fa52ae21cd5c82ec
    resource: repo://dashboard/src/views/Week.svelte
  - id: openwiki-source-47e567cb98956edcb53bcbd3
    resource: repo://dashboard/worker/api.test.js
  - id: openwiki-source-394f238f10df4406a597a196
    resource: repo://dashboard/worker/calendar.js
  - id: openwiki-source-7fc4ec3787abf1e07adb8d8f
    resource: repo://dashboard/worker/calendar.test.js
  - id: openwiki-source-e0922edba974cd178a66bf62
    resource: repo://dashboard/worker/fixtures/google.ics
  - id: openwiki-source-fab37fe2bf7e0b41e1a37929
    resource: repo://dashboard/worker/fixtures/icloud.ics
  - id: openwiki-source-761c8b9c5f5e1234a74d94a4
    resource: repo://dashboard/worker/index.js
generated: { by: "openwiki/0.7.2", at: "2026-12-29T18:01:38.058Z" }
verified:
  - by: openwiki/0.7.2
    at: 2026-12-29T18:01:38.058Z
---

# Calendar feed

The dashboard shows one merged calendar built from any number of iCal links (for example an iCloud
family calendar and a Google holiday calendar). The Worker does all fetching and parsing; the frame
receives a small, sorted JSON list.

```mermaid
flowchart TD
  cron["cron every 10 min"] --> update["updateCalendar: refresh, then maybe store"]
  req["GET /api/calendar"] --> read["read KV key calendar"]
  read -->|"no copy, or refresh param"| update
  read -->|"older than 75 min"| serve["serve the stored copy immediately"]
  read -->|"fresh copy"| serve
  serve -.->|waitUntil| update
  update --> fetch["fetch every CALENDAR_URLS feed in parallel"]
  fetch -->|ok| expandStep["prefilter, then expand with ical.js"]
  fetch -->|"HTTP error, not iCal, or throw"| reuse["reuse that feed's last good events"]
  expandStep --> mergeStep["merge: dedup, sort, strip sort keys"]
  reuse --> mergeStep
  mergeStep --> decide{"events or errors changed, or copy over 1 h old"}
  decide -->|yes| write["put KV key calendar"]
  decide -->|no| noop["leave the stored copy"]
```

The merged pipeline: the cron and the API route share one refresh function, and a failed feed keeps
its previous events.

## Configuration

`CALENDAR_URLS` (a secret) holds the links separated by spaces, commas or newlines
(`String(env.CALENDAR_URLS || '').split(/[\s,]+/).filter(Boolean)`); `webcal://` is rewritten to
`https://`. Each link's **position** in that list becomes the event's `cal` index, which the frame
maps to a colour (`calVars` uses `e.cal % 4` to pick one of four `--calN` CSS variable pairs) and
which is also how a previous copy's events are matched to their feed. Reordering the list therefore
reassigns colours and misattributes cached events.

`DISPLAY_TZ` is the fallback zone for times with no TZID and no `X-WR-TIMEZONE` (default `UTC`). The
window is 40 days back (`DAYS_BACK`, so the month view can show the whole current month) to 70 days
ahead (`DAYS_AHEAD`: five weeks of week view and the month view through next month). The result
lives in the single KV namespace `CALENDAR` under the key `calendar`; `wrangler.jsonc` registers the
`*/10 * * * *` cron trigger.

## Parsing (`dashboard/worker/calendar.js`)

`calendar.js` is pure functions with no Worker APIs, so it runs under `node --test`. It exports
`prefilter`, `expand` and `merge`; everything else is internal.

### `prefilter(text, from, to)`

A Google feed contains every event ever created, and full ical.js parsing was too slow for a cron
run (10 ms of CPU on the Workers Free plan). `prefilter` first unfolds continuation lines
(`text.replace(/\r?\n[ \t]/g, '')`), then does a cheap string scan over each `VEVENT` block:

- Keeps every event that has `RRULE`, `RDATE`, `RECURRENCE-ID` or `DURATION` — recurring events
  and their exceptions must survive so recurrence expansion can produce occurrences inside the
  window.
- Keeps one-off events whose `DTSTART`/`DTEND` **date strings** overlap `[from − 2 days,
  to + 2 days]`. The padding avoids losing events that cross the window edge; the comparison is on
  `YYYYMMDD` dates, not instants.
- Drops events with no `DTSTART`.
- Always keeps the `VTIMEZONE` blocks and the calendar-level `X-WR-TIMEZONE`.

The output is a trimmed iCal text (`BEGIN:VCALENDAR … END:VCALENDAR`) that ical.js can parse
quickly. `expand` calls `prefilter` itself, so every caller gets the trimming.

### `expand(text, cal, from, to, fallbackTz)`

`expand` runs the filtered text through ical.js and emits events that overlap the window
(`ev.endMs > from && ev.startMs < to`).

1. Registers every `VTIMEZONE` with ical.js's `TimezoneService`.
2. Resolves the start-time zone with `tzFor`: `DTSTART;TZID=…` first, then the feed's
   `X-WR-TIMEZONE`, then the `DISPLAY_TZ` fallback.
3. Splits components into three buckets:
   - standalone non-recurring events;
   - exception events (`RECURRENCE-ID`) — their instance key is recorded in a per-UID set so the
     matching generated occurrence is skipped;
   - recurring masters (`isRecurring()`, i.e. `RRULE`/`RDATE`), which are iterated later.
4. Emits each event through `toEvent`. Cancelled events (`STATUS:CANCELLED`) are dropped. Timed
   events become ISO instants; all-day events keep plain `YYYY-MM-DD` dates with an exclusive end so
   the frame shows them on each covered day without time-of-day ambiguity. An event with no `DTEND`
   is clamped to a zero-length span (`endMs = Math.max(endMs, startMs)`).
5. Recurring masters are expanded with `event.iterator(fastForward(event, from - duration))`. The
   walk is capped at `MAX_OCCURRENCES` (20,000) per master, stops as soon as the next occurrence is
   more than a day past the window, and skips occurrences ending more than a day before it.

`EXDATE` is honoured by ical.js's iterator; `RECURRENCE-ID` exceptions replace only the matching
occurrence because `expand` keys overrides by UID (`instanceKey` is the `YYYY-MM-DD` date for all-day
instances and an epoch-millisecond value for timed ones).

### Time zone resolution

`utcMs(t, tz)` converts an `ICAL.Time` to epoch milliseconds:

- All-day values map to UTC midnight of that date.
- UTC/Z values use `Date.UTC` directly.
- For IANA zone names (`America/Chicago`, `America/New_York`, …), `Intl.DateTimeFormat` is used
  (formatters cached per zone in a `Map`) with current DST rules. `zonedToUtc` computes the offset
  twice so the instant converges across a DST boundary.
- For non-IANA zone names, it falls back to the feed's `VTIMEZONE` via `t.toUnixTime()`.
- Floating times (no TZID and no ical.js zone) are interpreted in `tz`, which is the `DTSTART`
  parameter, `X-WR-TIMEZONE`, or `DISPLAY_TZ` / UTC — the IANA path is used when `tz` is a valid
  zone, otherwise UTC.

This is the piece most validated by the test fixtures: a weekly practice in CDT, a daily event
since 1995, a floating farmers market in the calendar's default zone, and a DST change where the
same wall-clock time shifts from 12:00Z to 13:00Z.

### `fastForward(event, from)`

ical.js walks recurrences from `DTSTART`. A daily event from 1995 would require thousands of
steps, so `fastForward` computes the last whole interval before the window and starts the iterator
there instead:

- `DAILY` and `WEEKLY` advance by whole days (`interval × 1` or `interval × 7`).
- `MONTHLY` and `YEARLY` advance by whole months (`interval` or `12 × interval`).
- Skipped (returns `undefined`, so the walk starts at `DTSTART`) when `COUNT` is present, when there
  is more than one `RRULE`, when the frequency is neither of the four above, when the shifted date
  would already be past the window, or when the start day is above 28 (to avoid month-length edge
  cases).

### `merge(lists)`

`merge` flattens all feed arrays, drops duplicates that share the same `uid` and `start` (the same
invite appearing on two calendars), sorts by `startMs`, then calendar index, then title, and strips
the internal `startMs`/`endMs` sort keys before returning the list.

The output shape is `{uid, cal, allDay, title, start, end, location?, holiday?}`.

## Refresh, storage and failure (`dashboard/worker/index.js`)

`refresh(env, previous)` collects the URLs, computes the window, and fetches all feeds in parallel
(`Promise.all`), returning a single object:

```js
{ updated, calendars: urls.length, errors, events }
```

- `webcal://` is rewritten to `https://` and the request asks for `Accept: text/calendar`.
- A response that is not `ok`, or whose body does not contain `BEGIN:VCALENDAR`, is treated as a
  failure ("not an iCal feed").
- A feed whose URL matches `/holiday/i` has its events marked `holiday: true` after expansion, so
  the frame can exclude holidays from counts.
- **Per-calendar failure isolation:** each feed is expanded inside its own `try`/`catch`. On failure
  the error is logged (`console.error`), an entry `{cal, error}` is pushed to `errors`, and that
  feed's last good events are recovered from `previous.events` by matching `e.cal === cal`, each
  re-hydrated with `startMs: Date.parse(e.start)` so `merge` can still sort it. Other feeds are
  unaffected, so a transient blip never blanks the wall display. With no previous copy the failed
  feed simply contributes nothing. The `errors` list travels in the payload, but nothing on the
  frame reads it — the only place the failure count surfaces is the cron's log line
  (`'cron …: N events, M errors'`).

`updateCalendar(env, previous)` writes the result to KV key `calendar` only when the serialized
`events` or `errors` changed, or when the stored copy is over an hour old (`HEARTBEAT_MS`, keeping
`updated` meaningful). The cron runs it every 10 minutes, so typical KV writes drop from 144 a day
to about 24, and the first run (no stored copy) always writes.

`GET /api/calendar` answers from KV. With no copy, or with `?refresh` (used by Settings → Reload,
which awaits it and then reloads the page), it refreshes synchronously and returns the new data. If
the copy is older than 75 minutes (`STALE_MS`, i.e. the cron fell behind) it answers with the copy
and refreshes in the background via `ctx.waitUntil`.

See [Worker routing, auth and caching](../worker/routing-auth-and-caching.md) for how the route is
authenticated and how the cron is wired.

## On the frame

`loadCalendar()` polls every 5 minutes (also on `resume()` and when Demo mode is toggled off) through
`single('calendar', …)`, so concurrent triggers share one request, and only replaces state when
`changed('calendar', data)` reports a difference; the last copy is kept in `localStorage`
(`frame-calendar`) so the frame boots with a calendar when offline. A failed request sets
`calendar.offline = true` and keeps whatever copy is loaded: Home and Week then show "Offline ·
showing the calendar from <time>" built from `calendar.data.updated`, or "Couldn't load the
calendar." with a **Try again** button when there is no cached copy at all. See
[App shell, state and polling](../frontend/app-shell-state-and-polling.md).

`eventsOn(events, day)` in `dashboard/src/lib/format.js` is the single way views ask for a day's
events. It lazily builds a day index (a `WeakMap` keyed by the events array) once per calendar copy:
timed events live under their local start day, all-day events under every day from start to
exclusive end (capped at 400 days). Home, Week, Month and the Ambient clock screen call it for many
days each minute, so this replaced repeated full scans.

The views read the merged list differently:

- **Month** (`views/Month.svelte`) derives a day key from the minute clock so its month grid rebuilds
  only when the date changes, not every minute; each cell shows up to three coloured dots plus a `+`
  marker and the selected day's rows.
- **Week** (`views/Week.svelte`) splits five weeks into seven day columns and uses the `holiday`
  flag to leave holidays out of the "more events ahead" badge count
  (`calendar.data.events.filter((e) => !e.holiday && Date.parse(e.start) >= from).length`).
- **Home** uses `eventsOn` for today (dropping finished timed events) and scans the already-sorted
  list for tomorrow through Sunday.
- **Ambient** picks the next timed event on today from `eventsOn`.

In Demo mode (`lib/demo.js`) no feed is touched: `demoCalendar()` invents a payload of the same shape
with `calendars: 2`, `errors: []` and `demo: true`.

## Tests and fixtures

`dashboard/worker/calendar.test.js` is the executable spec for parser edge cases. It fixes the clock
at `2026-10-12T12:00:00Z` and expands the window `now − 1 day` to `now + 14 days`, using two
fixtures:

- `worker/fixtures/google.ics` — `X-WR-TIMEZONE`/`VTIMEZONE` for `America/Chicago`; a weekly
  `MO,WE` "Soccer practice" from 2025 with an `EXDATE` (Oct 14), a moved `RECURRENCE-ID` instance
  ("Soccer practice (late start)") and a `STATUS:CANCELLED` instance; "Dentist", a one-off shared
  with the iCloud feed under the same UID; "Old event" (2019, out of window); the multi-day all-day
  "Grandma visiting" (`VALUE=DATE`, end exclusive); "Vitamins", a daily rule since 1995.
- `worker/fixtures/icloud.ics` — `America/New_York`; a deliberately folded `SUMMARY` ("Book club at
  Sarah's…"); a one-day all-day "Trash pickup"; "Farmers market" with a floating `DTSTART` (no TZID)
  that must be read in the calendar's `X-WR-TIMEZONE`; the same "Dentist" invite.

Covered by `calendar.test.js`:

- weekly recurrence with `EXDATE`, moved and cancelled instances (and the `location` field);
- a daily event since 1995 expanding only inside the window (15 occurrences, all at 12:00Z);
- multi-day all-day events keeping plain dates with an exclusive end;
- one-off events outside the window dropped by `prefilter` before parsing, while `VTIMEZONE`
  survives;
- iCloud specifics: folded lines, `TZID`, floating times, all-day events;
- merging two calendars, sorting, and dropping the shared-invite duplicate;
- a DST change keeping wall-clock time (31 Oct 12:00Z in CDT vs 2 Nov 13:00Z in CST);
- fast-forwarded `MONTHLY` and `YEARLY` (and `WEEKLY;INTERVAL=2`) rules matching a full ical.js
  walk — the reference walk is the same rule with `;COUNT=100000`, which disables `fastForward`.

`worker/api.test.js` covers the calendar at the Worker level: the stale copy being served while the
background refresh stores the new event, holiday-feed marking, the agent token being refused on
`/api/calendar`, and the cron writing KV only on change or hourly (including the first run). The
per-feed last-good reuse path in `refresh` has no dedicated automated test. Run both with
`npm test` (`node --test worker/*.test.js`); see
[Tests and verification](../testing/tests-and-verification.md).
