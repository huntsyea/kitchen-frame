---
type: data-pipeline
title: Weather and day/night theme
description: The Open-Meteo weather proxy and its compact response, and how the frame uses sunrise and sunset (or a pinned preference) to switch between the light and dark palettes and dim the clock screen at night.
tags: [weather, open-meteo, theme, dark-mode, sunrise, sunset]
sources:
  - id: openwiki-source-136e4998beec00d02c60296f
    resource: repo://dashboard/src/lib/api.js
  - id: openwiki-source-e12fdae11ea7713285efd699
    resource: repo://dashboard/src/lib/format.js
  - id: openwiki-source-3a4039a222339b2ae26827c1
    resource: repo://dashboard/src/lib/state.svelte.js
  - id: openwiki-source-c6ab41d2c60e61a512f2f030
    resource: repo://dashboard/src/platform/tv/tv.css
  - id: openwiki-source-708fd2723f1c868a90846112
    resource: repo://dashboard/src/style.css
  - id: openwiki-source-0709ad466b2ea97742fcdea4
    resource: repo://dashboard/src/views/Ambient.svelte
  - id: openwiki-source-2dc3fe6d8316a9b6f04164fb
    resource: repo://dashboard/src/views/Home.svelte
  - id: openwiki-source-47e567cb98956edcb53bcbd3
    resource: repo://dashboard/worker/api.test.js
  - id: openwiki-source-761c8b9c5f5e1234a74d94a4
    resource: repo://dashboard/worker/index.js
  - id: openwiki-source-cb5a2109e8a56015671f5cae
    resource: repo://dashboard/worker/weather.js
generated: { by: "openwiki/0.7.2", at: "2026-12-29T18:01:38.058Z" }
verified:
  - by: openwiki/0.7.2
    at: 2026-12-29T18:01:38.058Z
---

# Weather and day/night theme

Weather appears in the top bar, on Home and on the idle clock screen. Its sunrise and sunset times
also drive the dashboard's light/dark theme, so weather loading late (or not at all) only delays the
sun-based switch — it never disables the theme.

## Worker: `GET /api/weather`

The route is a thin proxy: `index.js` authenticates the request and returns `json(await getWeather(env))`,
so the weather response inherits the Worker's default `Cache-Control: no-store` and is never shared
between frames ([routing and caching](../worker/routing-auth-and-caching.md)).

`getWeather()` calls [Open-Meteo](https://open-meteo.com) (free, no API key) for the configured
location: `WEATHER_LAT` and `WEATHER_LON` (secrets in this deployment; rounded coordinates are fine)
and optional `WEATHER_UNIT` — anything other than `celsius` is treated as `fahrenheit`. Without
coordinates it returns `{error: 'Set WEATHER_LAT and WEATHER_LON'}` instead of calling upstream.

The upstream request asks for:

- current: `temperature_2m`, `apparent_temperature`, `weather_code`, `is_day`;
- daily: `temperature_2m_max`, `temperature_2m_min`, `precipitation_probability_max`, `weather_code`,
  `sunrise`, `sunset`;
- five forecast days with `timezone: auto` and the chosen temperature unit.

The upstream fetch is edge-cached for 10 minutes (`cf: { cacheTtl: 600, cacheEverything: true }`) so
bursts of frame polls (multiple frames, a reload, the idle-screen refresh) do not each hit Open-Meteo.
A non-OK upstream status throws `Open-Meteo HTTP <status>`, which `index.js` turns into a 502 JSON
error. Note the cache TTL is shorter than the frame's 15-minute poll cadence, so consecutive polls
usually miss the cache; an individual response can still be up to 10 minutes old.

`shape()` reduces the response to what the screen shows:

```json
{ "unit": "F", "temp": 66, "feels": 65, "code": 0, "day": false,
  "days": [{ "date": "2026-10-12", "hi": 88, "lo": 55, "rain": 0, "code": 1,
             "sunrise": "2026-10-12T07:03", "sunset": "2026-10-12T18:24" }, …],
  "updated": "…" }
```

Temperatures are rounded to whole degrees. Dates and sunrise/sunset are local wall-clock strings
(`YYYY-MM-DDTHH:MM`) in the location's own zone, which is what the theme compares against. The daily
precipitation probability defaults to `0` when Open-Meteo does not provide it. `updated` is a fresh
ISO timestamp generated per response.

## Rendering weather

`weatherInfo(code, day)` in `src/lib/format.js` maps WMO weather codes to a label, a Lucide icon name
and a tint (`sun` yellow or `rain` blue), with night variants for clear and partly cloudy: code 0
becomes "Clear" with the moon icon, and codes 1–2 become "Partly Cloudy" with a plain cloud instead of
a sun tint. The top bar (`App.svelte`), Home and the Ambient clock screen call it with the current
`day` flag from `weather.data`; the four-day forecast strip on Home omits the `day` argument and
therefore always gets daytime icons.

Home shows the current temperature and condition, today's high/low, and the next four days
(`days.slice(1, 5)`) with highs/lows and a rain probability shown only when it reaches 30 %. The top
bar and Ambient show only the current temperature and icon. Views simply render nothing when
`weather.data` is null; Home additionally shows "Weather isn't set up yet." when `weather.error` is
set. The shaped `feels` value and the `updated` timestamp are not displayed by any view.

## Polling, state and persistence

`loadWeather()` runs every 15 minutes through `every(15 * MIN, loadWeather)`, deduplicates concurrent
requests with `single('weather', …)`, and ignores responses that carry an `error` field (they are
re-thrown into `weather.error` so the "not set up" note can appear). It is module-private: there is no
exported manual refresh, so the 15-minute tick is the only trigger.

`weather.data` starts from `cached('weather')`, the last good response stored in localStorage as
`frame-weather`, so the theme can already use real sunrise/sunset values on the first render after a
reboot even before the first fetch succeeds. On success the poller calls `changed('weather', w)`,
which compares the serialised payload with the last copy, writes it to `frame-weather`, and returns
true only if it differs. Because `shape()` stamps a new `updated` timestamp on every response, the
comparison always differs in practice, so every successful poll reassigns `weather.data` and re-runs
`applyTheme()` — the dedupe guard never actually suppresses a successful weather update. See
[app shell, state and polling](../frontend/app-shell-state-and-polling.md) for the shared polling
machinery and for the `ui.hidden` pause used by the TV shell.

## Theme decision path

`applyTheme()` in `src/lib/state.svelte.js` is the single place that decides light or dark, and the
only writer of the root `data-theme` attribute. It reads the preference, falls back to today's sunrise
and sunset from `weather.data`, and sets both `ui.theme` and the attribute.

```mermaid
flowchart TD
    A["applyTheme()"] --> B{"ui.themePref"}
    B -->|light| L["dark = false"]
    B -->|dark| D["dark = true"]
    B -->|auto| C["today = weather day whose date matches local dayKey"]
    C --> R["rise = today.sunrise else 07:00 local"]
    C --> S["set = today.sunset else 19:00 local"]
    R --> H{"now earlier than rise, or at/after set?"}
    S --> H
    H -->|yes| D
    H -->|no| L
    L --> X["ui.theme = light, html data-theme light"]
    D --> Y["ui.theme = dark, html data-theme dark"]
    X --> Z["CSS custom properties under data-theme repaint"]
    Y --> Z
```

The decision path in words:

- **Pinned preference wins.** `ui.themePref === 'light'` or `'dark'` short-circuits the whole
  sun calculation; the choice ignores weather entirely.
- **`auto` (the default) compares against the sun.** `applyTheme()` finds the entry in
  `weather.data.days` whose `date` equals the local day (`dayKey(clock.now)`) and parses its
  `sunrise`/`sunset`. The theme is dark when `now < rise` or `now >= set` — light is the half-open
  interval from sunrise inclusive to sunset exclusive.
- **The 7:00 / 19:00 fallback is per boundary and not just a cold-start condition.** Each bound falls
  back independently: a missing `weather.data`, a missing day record (for example an offline cached
  copy from yesterday), or a missing sunrise/sunset field all resolve that bound to 07:00 or 19:00
  local time built from the current clock date.
- **Output is an attribute, not a component state.** `applyTheme()` sets `ui.theme` and
  `document.documentElement.setAttribute('data-theme', ui.theme)`. Before the first call, no
  attribute exists and `:root` supplies the light palette, so a freshly booted frame paints light for
  an instant rather than flashing dark.

`?theme=light|dark|auto` in the URL is read at module initialisation: it writes both `frame-theme` in
localStorage and `ui.themePref`, so a value passed once over ADB persists as the normal preference
with no separate sticky flag. `?theme=auto` is the way back to following the sun. The preference is
also editable in Settings → Appearance, which goes through `setSetting('themePref', …)`.

`applyTheme()` is re-evaluated from four places:

- the minute-aligned clock tick in `start()`, which also runs immediately at boot;
- `loadWeather()` after a changed weather response;
- `setSetting('themePref', …)` when the user picks a theme;
- `resume()`, when a backgrounded platform shell (the TV app) comes back, so a sunrise or sunset that
  passed while hidden is applied at once. `resume()` does not refetch weather; the next 15-minute tick
  does.

## Palettes: one attribute repaint

`src/style.css` defines the two palettes under `:root, [data-theme="light"]` and
`[data-theme="dark"]`, using iOS system colours (grounds, sheets, tracks, label/secondary/tertiary
text, separators, accents with separate `-text` variants, and the four calendar colours with tints).
Every component styles itself with those custom properties, so switching theme is a single attribute
change on `<html>` that repaints through CSS inheritance with no Svelte re-render and no extra
memory. The TV build has its own theme-aware token: `--focus` is `#007aff` in light and `#64d2ff`
under `[data-theme="dark"]` in `src/platform/tv/tv.css`, so the remote's focus ring follows the theme
too. See [views, components and design system](../frontend/views-components-and-design-system.md) for
the token roles.

## Night on the clock screen

`Ambient.svelte` treats `ui.theme === 'dark'` as night (it derives `night` from the resolved theme, so
a pinned dark preference dims the screen during the day too). The clock-screen text drops to 70 %
opacity and the photo layer to 45 %, so the kitchen is not lit up after sunset. Photos are only shown
at night when Settings → Photos at night is set to Dimmed (`ui.nightPhotos`, localStorage
`frame-night-photos`, default on), as decided by `photosVisible()`; with it off, the slideshow clears
after sunset and only the dimmed clock text remains on black. See
[photos and slideshow](./photos-and-slideshow.md).

## Configuration and operations

- `WEATHER_LAT` / `WEATHER_LON` are `wrangler secret` values (or `vars` / `.dev.vars` locally);
  `WEATHER_UNIT=celsius` switches the unit. Without the coordinates the Worker returns an error
  object, the frame logs it into `weather.error`, and `auto` theme keeps using 7 AM / 7 PM forever.
- Sunrise and sunset are parsed from the location's local wall-clock strings by `new Date(...)`, which
  interprets them in the frame's own local zone. The frame's clock time zone should therefore match
  the configured weather location, or the sun-based switch fires at the wrong wall-clock time.
- Because `weather.data` is restored from `frame-weather` at boot, an offline frame keeps the last
  known sunrise/sunset until the cached day no longer matches the current date, at which point the
  fallback takes over.

## Tests

`worker/api.test.js` has one case for weather: it feeds `shape()` a sample Open-Meteo payload and
asserts the rounded temperatures, unit, `day` flag, and the per-day high/low, rain, code and
sunrise/sunset strings. `weatherInfo`, the theme decision function and the night dimming have no
automated coverage — the theme path is verified by reading `state.svelte.js` and on the device. See
[tests and verification](../testing/tests-and-verification.md).
