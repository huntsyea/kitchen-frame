---
type: design-system
title: Views, components and design system
description: The dashboard's tab views and shared components, its flat iOS-widget design tokens with light and dark palettes, the generated Lucide icon set, and the styling floor every style must respect on the frame's WebView 106 and on the TV's Chromium 76 — including the build-time CSS lowering and the component hooks the TV remote focuses.
tags: [svelte, views, components, css, design-tokens, webview-106, chromium-76, tv-remote, icons]
verified:
  - by: openwiki/0.7.2
    at: 2026-12-29T18:01:38.058Z
sources:
  - id: openwiki-source-a49bc3873fe9977f6676320a
    resource: repo://dashboard/scripts/icons.mjs
  - id: openwiki-source-e750a1456d0e2124c9a44bd5
    resource: repo://dashboard/scripts/legacy-css.js
  - id: openwiki-source-262fee19998c22821ad4184a
    resource: repo://dashboard/src/App.svelte
  - id: openwiki-source-cb58fcd546033995bfd576fe
    resource: repo://dashboard/src/components/Avatar.svelte
  - id: openwiki-source-f1dd99229f424fd284a9fc46
    resource: repo://dashboard/src/components/Icon.svelte
  - id: openwiki-source-81e5843e3f05d867bcedaa39
    resource: repo://dashboard/src/components/NowPlaying.svelte
  - id: openwiki-source-c4b38680680ad780caf9b87f
    resource: repo://dashboard/src/components/TaskRow.svelte
  - id: openwiki-source-e12fdae11ea7713285efd699
    resource: repo://dashboard/src/lib/format.js
  - id: openwiki-source-ecaa1558635a0557e07091ed
    resource: repo://dashboard/src/platform/tv/main.js
  - id: openwiki-source-17ad239d545ae4a626b97cb0
    resource: repo://dashboard/src/platform/tv/remote.js
  - id: openwiki-source-c6ab41d2c60e61a512f2f030
    resource: repo://dashboard/src/platform/tv/tv.css
  - id: openwiki-source-708fd2723f1c868a90846112
    resource: repo://dashboard/src/style.css
  - id: openwiki-source-0709ad466b2ea97742fcdea4
    resource: repo://dashboard/src/views/Ambient.svelte
  - id: openwiki-source-2dc3fe6d8316a9b6f04164fb
    resource: repo://dashboard/src/views/Home.svelte
  - id: openwiki-source-8bce032e91b723abad8258ba
    resource: repo://dashboard/src/views/List.svelte
  - id: openwiki-source-51ad52cbd5c10d5789425706
    resource: repo://dashboard/src/views/Month.svelte
  - id: openwiki-source-3d6f161fa50a397e804302b6
    resource: repo://dashboard/src/views/Music.svelte
  - id: openwiki-source-e23f10edc2b18bc6bf441d7b
    resource: repo://dashboard/src/views/RecipePage.svelte
  - id: openwiki-source-b71f48d25054178a3449df1f
    resource: repo://dashboard/src/views/Recipes.svelte
  - id: openwiki-source-b1a66f44fa52ae21cd5c82ec
    resource: repo://dashboard/src/views/Week.svelte
  - id: openwiki-source-e445b2c9ec766aa6a4917d15
    resource: repo://dashboard/vite.config.js
  - id: openwiki-source-a50073baaf6efed4c04ddbde
    resource: repo://dashboard/vite.tv.config.js
generated: { by: "openwiki/0.7.2", at: "2026-12-29T18:01:38.058Z" }
---

# Views, components and design system

The dashboard looks like "calm, flat iOS widgets": large type readable from across a kitchen, one accent per widget, and no decoration the frame's low-power GPU would have to paint. `DESIGN.md` and `.impeccable/design.json` are the full design record; this page covers how the code realises them and the floor that shared styles must respect.

One set of views ships twice: the frame build (`vite.config.js`, Android WebView 106) and the TV build (`vite.tv.config.js`, Chromium 76). Both use the same `src/style.css`, `App.svelte`, views and components, so every style and every interactive hook has to be valid for the older engine too.

## Hard platform rules

The frame runs Android WebView 106 on an RK3326 with a Mali GPU (see [kiosk and device](../device/kiosk-app-and-frame.md)). Styles must:

- avoid `oklch()`, `color-mix()`, CSS nesting, `:has()` and 4/8-digit hex colours (use `rgba()` for tints);
- use flat fills only: no shadows, blurs or filters;
- lay out for a 1280 CSS px viewport (1280×720 on the frame at 1.5×).

The build enforces part of this: `vite.config.js` targets `chrome106` for JS and `chrome61` for CSS, deliberately lower so the minifier never rewrites `rgba()` into 8-digit hex, which that WebView rejects.

### The TV floor (Chromium 76)

The Samsung TV app is the same source built for Chromium 76 ([Tizen README](../../tizen/README.md)). Three layers keep that build valid:

| Layer | What it handles |
| --- | --- |
| `scripts/legacy-css.js` (build-time plugin) | Svelte's `:where()` scoping (Chromium 88) and flex `gap` (Chromium 84). |
| `src/platform/tv/polyfills.js` | `String.prototype.replaceAll`, which Svelte's runtime calls when it creates a template. |
| `src/platform/tv/tv.css`, gated on `html.tv` | Focus rings and the layout-critical gaps the shared views still have: `aspect-ratio`, `overflow-wrap: anywhere`, an absolutely positioned `<button>`, and `100vw`/`100vh`. |

`vite.tv.config.js` builds as one classic script and one stylesheet (`cssCodeSplit: false`) specifically so `legacyCss()` has a single CSS asset to rewrite; the plugin only runs on a production build (`apply: 'build'`, `enforce: 'post'`). `toChromium76(css)` then does two things:

- **De-`:where()`.** Svelte scopes component selectors as `:where(.svelte-hash)`; Chromium 76 would drop every such rule, so each becomes the plain class. That raises those selectors' specificity a little, on the more specific descendant rules, which keeps the intended overrides. The rewrite only matches the single-class form `:where(.name)`.
- **Shim flex `gap`.** The stylesheet is parsed (rules, recursed `@media`/`@supports`, other at-rules kept verbatim) and every rule declaring `gap`/`row-gap`/`column-gap` on a non-grid container has `sel>*+*{margin-left:…}` or `{margin-top:…}` inserted immediately after it, sized from the matching gap. Direction comes from the rule's own `flex-direction`, a `display: flex` in the same rule, or an earlier flex rule whose last-compound class set matches. Grid gaps are left alone (native in Chromium 66). Documented limits: an unrecognised flex container is skipped, and a child that sets its own margin on that side keeps it rather than getting gap *plus* margin.

```mermaid
flowchart TD
  S["Shared styles: style.css plus the styles inside App, views and components"] --> F["Frame build: vite.config.js, chrome106 JS and chrome61 CSS"]
  S --> T["TV build: vite.tv.config.js, target chrome76, one CSS asset"]
  T --> P["legacyCss post-build pass over the CSS asset"]
  P --> W["toChromium76: :where, then the flex-gap child-margin shim"]
  W --> C["platform/tv/tv.css: html.tv fallbacks for what 76 still lacks"]
  C --> TV["Chromium 76 on the TV, zoomed 1.5x to fill 1920x1080"]
  F --> FR["Android WebView 106 on the frame"]
```

How a shared style reaches each engine: the frame path is unchanged, and the TV path adds the lowering pass plus the `html.tv` fallback sheet.

Consequences for anyone adding a style:

- Flex `gap` is fine in shared components, but do not rely on a flex child's margin being additive with it; and if a container's `display: flex` is not visible to the shim (for example a flex container declared only through a class the shim cannot key), the gap is not lowered at all.
- Anything newer than Chromium 76 that the *layout depends on* needs an `html.tv` fallback in `platform/tv/tv.css` — as `aspect-ratio` (recipe cards hold their square with a `padding-top: 100%` `::before`), `overflow-wrap: anywhere` (`word-wrap: break-word` on `body`), and `.standby` (an absolutely positioned `<button>` shrinks to zero width in that engine, so the clock screen gets explicit 100% width and height). A declaration whose absence merely degrades (no layout change) is simply ignored by the old engine.
- Never use `100vw`/`100vh` as the only size of a full-screen element: the TV zoom scales them twice, so `platform/tv/main.js` publishes `--tv-w`/`--tv-h`, and `tv.css` re-states `.stage` and Music's `.top`/`.art` in terms of them.
- Keep `contain`/`content-visibility`-style hints as hints; they degrade silently on the old engine.

## Tokens (`src/style.css`)

All colours are CSS custom properties defined twice, under `:root, [data-theme="light"]` and `[data-theme="dark"]`, using the iOS system palette: ground, sheet, track and thumb surfaces; label/secondary/tertiary text; separators; blue/orange/red/yellow accents with separate `-text` variants that meet 4.5:1 on sheets; and four calendar colours (`--cal0`…`--cal3`, each with a `-tint`). `calVars(e)` in `src/lib/format.js` maps an event's feed index to those variables. Switching theme is one attribute change on `<html>` (see [weather and theme](../feeds/weather-and-theme.md)). The TV layer adds one more theme-aware token of its own: `--focus` for the remote's ring.

Global rules: `box-sizing: border-box`, system font stack at 18px, no text selection or tap highlight, unstyled buttons, tabular numerals via `.num`, a visible focus outline, and `.sheet` — the widget primitive (white/dark card, 28px radius, 24×26px padding).

**The text-accent rule.** Use the `-text` accent tokens for coloured text (e.g. links, overdue labels); use the plain accents for fills, rings and icons. The source states the rule next to the `-text` declarations, and every view follows it: `.more`, `.done` and `.back` text take `--blue-text`, overdue due dates take `--red-text`, while the task ring fill takes the view's plain `--accent`.

## Icons

`scripts/icons.mjs` generates `src/lib/icons.js` from `lucide-static` for a fixed list of names (UI glyphs and weather states); run `node scripts/icons.mjs` after adding one. `Icon.svelte` renders them as 24px-grid SVGs with 2px round strokes using `currentColor`. Icons are never drawn by hand.

## App shell (`src/App.svelte`)

The shell layers the screen:

- A top bar with a segmented tab control starting at the left edge: Home, Calendar, Groceries, Tasks, Recipes, and Music only when the frame has a Home Assistant URL and token.
- On the right: the current time (except on Home), weather icon and temperature, a play button that starts the slideshow immediately, and the Settings gear.
- Only the active view is mounted in `<main>`, and no dashboard view exists in the DOM while the clock screen is up. Hidden screens therefore do no per-minute work and keep memory small.
- Overlays are layered above the view in this order: Settings (hidden while idle), the idle `Ambient` clock screen, and agent messages over everything (held back in demo mode).

See [app shell, state and polling](./app-shell-state-and-polling.md) for boot, polling and state details.

## Screens (`src/views/`)

| View | What it shows |
| --- | --- |
| `Home` | Date and large clock; Today's events (finished ones drop off) and Upcoming for the rest of the week; weather with forecast; Tasks; now playing when music is on. |
| `Week` / `Month` | Calendar tab with a Week/Month switch (remembered). Week pages through five weeks with tap-to-expand events and a "more ahead" count that ignores holidays; Month is an iPhone-style grid of dots beside the selected day's events, for this month and next. |
| `List` | Groceries (one card, items in columns under aisle headings) and Tasks (a board of section cards). See [Todoist lists](../feeds/todoist-lists.md). |
| `Recipes` / `RecipePage` | Explore and Saved grids and the recipe page. See [recipes](../features/recipes.md). |
| `Music` | Speaker picker, artwork, transport, progress and volume. See [Home Assistant](../integrations/home-assistant-music-and-speech.md). |
| `Ambient` | The idle clock screen and slideshow. See [photos](../feeds/photos-and-slideshow.md). |

All calendar views ask for a day's events through `eventsOn()`, which uses a per-feed day index.

### Layout and scroll behaviour

- **Home** is a 3-column grid (`412px 1fr 1fr`, 20px gap). The first column holds the date, 156px clock, optional now-playing card, and the weather sheet at the foot. The other two columns are scrollable sheets: calendar (Today + Upcoming) and Tasks. Footer actions stay visible while content scrolls inside the sheet.
- **Week** fills the remaining height with a single sheet divided into seven equal day columns (`repeat(7, 1fr)`). Each column has its own scrollable event list, a weekday label and a date disc (the current day is a red disc). Events are source-tinted rounded blocks; past events lose the tint and become secondary text.
- **Month** (`Month.svelte`) is a 2-column layout: a 7×n dot grid on the left and a selected-day event list on the right. The selected day defaults to today in the current month, otherwise the 1st; the grid is rebuilt only when the date changes.
- **List** has a header bar and either a single multi-column flow card (Groceries) or a board of section cards (Tasks). Task boards keep empty section cards so they mirror Todoist, and unsectioned tasks float above in a full-width card that flows into up to three columns.
- **Recipes** uses a 5-column photo grid, with category chips stretched across the top. Explore/Saved panes are hidden with `visibility: hidden` while a recipe page is open so scroll position and decoded images are preserved.
- **Music** is a top area (`calc(100vh - 224px)` square artwork on the left, now-playing details on the right) above a horizontally scrollable speaker row. The artwork is sized explicitly rather than with `aspect-ratio` so the first frame after a tab switch is already laid out.
- **Ambient** is a full-screen black stage. With photos it shows them filling the screen, the clock aligned to the bottom over a gradient scrim, and a 1.2-second cross-fade between slides. Without photos it shows a large centered clock and a side column.

## Components (`src/components/`)

- `TaskRow` — check ring, text, small grey line (due, section, note) and `Avatar` (initials on a colour derived from the assignee id).
- `EventRow` — calendar-coloured event with time range (optionally its day).
- `NowPlaying` — compact now-playing card on Home only; a tap opens the Music tab and its button pauses without leaving Home. The clock screen draws its own inline music line instead.
- `Message` — full-screen agent message covering everything (see [agent messages](../features/agent-messages.md)).
- `Settings` — the settings sheet (see [app shell](./app-shell-state-and-polling.md)).
- `Icon` — Lucide glyphs.

## Hooks the TV remote layer depends on

`src/platform/tv/remote.js` adds remote control to the *unchanged* shared views: it never listens for view-specific events, it decides where focus goes from DOM queries. That makes a handful of class names, roles and element types part of the contract, and renaming one silently loses the behaviour.

**Focus targets.** Candidates come from `button:not([disabled]), input:not([disabled]), [data-tv-scroll]` inside the active layer, filtered to elements with a non-zero box and `visibility !== 'hidden'`. So an interactive control must be a real `<button>` or `<input>` to be reachable; a `<div role="button" tabindex="0">` is not a stop (the `NowPlaying` card is one, which is why only its inner play button takes focus on the TV). A `disabled` button is skipped, which is how the pager arrows at either end stop taking focus.

**Scrollers.** `remote.js` keeps a small selector list — `.cal .scroll`, `.month .list .events`, `.steps .scroll`, `.cover .body` — and marks any matching element that overflows its box (`scrollHeight > clientHeight + 4`) *and* contains no button with `data-tv-scroll` plus `tabIndex = 0`; a long text block therefore becomes its own focus stop, and Up/Down scroll it by 60 % of the visible height until it reaches the end before moving focus on. The mark is removed again when it stops overflowing. A new long-text region needs to appear in that list to be scrollable with the remote.

**Layers.** Focus never leaves the layer that owns it, resolved in this order: `.tv-connect` (the Connect panel), `.cover` (a message), `[role="dialog"]` (the Settings panel), `.detail` (an open recipe page), `.stage` (the whole app), `document.body`. These are exactly the hooks the views already carry, and their stacking (`z-index` 10 for `Ambient`, 20 for the Settings scrim, 40 for a message cover, 60 for the Connect panel) matches the order in which the remote resolves them.

**Back and recovery.** Back steps out one level by clicking known hooks: the Connect panel's close, `.cover .x` for a message (messages are never dismissed by Back), `ui.settingsOpen` (then refocusing `.top [aria-label="Settings"]`), `.detail .back` for a recipe page, and `form.add button[type="button"]` for the list add field; then the clock screen, the Home tab, and finally exit. After OK presses a button, focus is recovered 450 ms later if the control vanished (a completed task row, a closed sheet), landing nearest where focus last was.

**Tabs and keys.** `nav[role="tablist"] [role="tab"]` (the top bar only — the Week/Month and Explore/Saved switches use `div.seg role="tablist"`, so CH± and the 1–6 keys stay on real tabs) is what CH+/CH− and the number keys drive, and `aria-selected="true"` is how focus finds the current one. Text inputs keep Left/Right for the caret until it reaches an end; a range input (the volume slider) keeps both.

**Focus styling.** `platform/tv/tv.css` draws the ring as an inset `box-shadow` on `button:focus`, `input:focus` and `[data-tv-scroll]:focus`, overridden per shared class: `button.card` (photo cards) draws it with an `::after` border over the photo, `.seg button` keeps its selected fill with a thinner inner ring, `.row`/`.ing` round off, and the text-only `.done`, `.more` and `.back` buttons gain padding (pulled back with a negative margin) so the ring has room. Those class names in the views are therefore load-bearing for TV appearance as well as layout.

## Performance habits in views

- Only the active view is mounted; hidden panes inside Recipes use `visibility: hidden` rather than being rebuilt.
- Long grids use lazy images with async decoding and `content-visibility: auto`.
- Views derive from the minute clock sparingly (the Month grid rebuilds only when the date changes).
- All clocks, temperatures, dates, times and counts use tabular numerals via `.num`.
- Photo slideshow layers are capped at two (the one showing, the one fading in), which the TV memory budget relies on.
