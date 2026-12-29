---
type: data-pipeline
title: Todoist lists (Tasks and Groceries)
description: How the Worker proxies two Todoist projects (named by TODOIST_TODO_PROJECT / TODOIST_GROCERY_PROJECT) into the Tasks and Groceries lists, with sections, assignees and description notes; how the frame polls, renders and optimistically edits them; and the bulk-add path used by recipes.
tags: [todoist, tasks, groceries, worker, svelte, polling]
verified:
  - by: openwiki/0.7.2
    at: 2026-12-29T18:01:38.058Z
sources:
  - id: openwiki-source-262fee19998c22821ad4184a
    resource: repo://dashboard/src/App.svelte
  - id: openwiki-source-c4b38680680ad780caf9b87f
    resource: repo://dashboard/src/components/TaskRow.svelte
  - id: openwiki-source-136e4998beec00d02c60296f
    resource: repo://dashboard/src/lib/api.js
  - id: openwiki-source-3a4039a222339b2ae26827c1
    resource: repo://dashboard/src/lib/state.svelte.js
  - id: openwiki-source-2dc3fe6d8316a9b6f04164fb
    resource: repo://dashboard/src/views/Home.svelte
  - id: openwiki-source-8bce032e91b723abad8258ba
    resource: repo://dashboard/src/views/List.svelte
  - id: openwiki-source-e23f10edc2b18bc6bf441d7b
    resource: repo://dashboard/src/views/RecipePage.svelte
  - id: openwiki-source-47e567cb98956edcb53bcbd3
    resource: repo://dashboard/worker/api.test.js
  - id: openwiki-source-761c8b9c5f5e1234a74d94a4
    resource: repo://dashboard/worker/index.js
  - id: openwiki-source-fd5601bf85cef5c591f92e95
    resource: repo://dashboard/worker/todoist.js
generated: { by: "openwiki/0.7.2", at: "2026-12-29T18:01:38.058Z" }
---

# Todoist lists (Tasks and Groceries)

Two tabs come from Todoist: **Tasks** (`todo`) and **Groceries** (`groceries`). Each is a projection of one Todoist project, named by a Worker variable. Home renders the same Tasks list in its Tasks widget, so it stays in step with the Tasks tab.

## Configuration

| Name | Kind | Purpose |
| --- | --- | --- |
| `TODOIST_TOKEN` | secret | Todoist API token (`npx wrangler secret put TODOIST_TOKEN`). Without it the list routes answer 503 `{error: "Add TODOIST_TOKEN to connect Todoist"}` and the frame shows "Todoist isn't connected yet." |
| `TODOIST_TODO_PROJECT` | var | Project name for `todo` (default "To-do"; this deployment uses "Household") |
| `TODOIST_GROCERY_PROJECT` | var | Project name for `groceries` (default "Groceries"; this deployment uses "Grocery List") |

The token never reaches the frame: `dashboard/worker/todoist.js` is the only module that talks to `https://api.todoist.com/api/v1`, attaching `Authorization: Bearer $TODOIST_TOKEN` to every request. The frame calls `/api/lists/:list` with its `DASHBOARD_KEY` bearer, which `worker/index.js` checks before any list route runs, and an unknown list segment (`/api/lists/chores`) falls through to 404 whether or not a token is set.

## Worker (`dashboard/worker/todoist.js`)

- **Project lookup.** The configured name is lowercased and matched against `/projects`. `paged()` walks the API with `limit=200` and a `next_cursor`, stopping at 1,000 results. The name→id map (`projectIds`) is cached per isolate, and concurrent callers share one in-flight `/projects` request (`listing`), so a 40-item bulk add on a cold isolate lists projects once. If the map is warm but the configured name is absent, every request re-lists projects and then fails with `No Todoist project named "…"`; a failed listing leaves the map unset so the next request retries.
- **`getList`** fetches the project's tasks on every request, in parallel with the project's metadata, and returns `{project, items, sections, people, updated}`, where `project` is the configured or default name and `updated` is an ISO timestamp.
- **Metadata cache.** Sections (sorted by `section_order`, reduced to `{id, name}`) and collaborators (id → name, falling back to email then "Someone"; only shared projects have any) change rarely while tasks change every poll, so `projectMeta` caches them per isolate for 10 minutes, keyed by project id. Both metadata fetches swallow errors into `[]`, and that empty result is cached too, so a transient Todoist blip can hide sections or assignees for up to 10 minutes.
- **`sortTasks`** drops subtasks (`parent_id`) and completed tasks (`checked`). Groceries keep Todoist's own `child_order`; to-dos sort dated items first by date (a missing date sorts as `9999`, so overdue floats to the top) and fall back to `child_order`. Each item is `{id, content, due?, section?, assignee?, note?}`, where `due` is the date part only (`YYYY-MM-DD`), `section` is the section **id**, `assignee` is the responsible user id as a string, and `note` is the first non-empty line of the task description, trimmed and cut to 120 characters with an ellipsis (e.g. "For: Beef Mandi" written by a recipe). Absent fields are omitted rather than sent as null.
- **Writes.** `addItem` creates a task in the project (`content`, optional `description`) and returns only `{id, content}`; `completeItem` closes a task by id. The close endpoint is not checked against the list's project, so any task id the caller supplies is closed with the household token.

Routes in `dashboard/worker/index.js`:

| Route | Body | Result |
| --- | --- | --- |
| `GET /api/lists/todo` or `/groceries` | | the list |
| `POST /api/lists/:list` | `{content, description?}` | the new item |
| `POST /api/lists/:list` | `{items:[{content, description?}, …]}` | `{items:[…]}`, added in parallel, at most 40 |
| `POST /api/lists/:list/:id/done` | | `{ok:true}` |

Content and descriptions are trimmed and cut to 500 characters; a single add with no content after trimming returns 400 `content required`, a bulk add with no usable items returns 400 `items required`. Any Todoist or lookup failure is caught by the Worker's outer handler and returned as 502 `{error: <message>}` — the frame turns that message into a visible error. All API responses are `no-store`. The bulk-add route exists for [recipes](../features/recipes.md) ("Add N to Groceries").

```mermaid
sequenceDiagram
  participant Frame as Frame
  participant W as Worker lists route
  participant T as Todoist API v1
  Frame->>W: GET /api/lists/groceries, every minute or on tab open
  opt name to id map is cold or missing the name
    W->>T: GET /projects, paged
    T-->>W: projects, cached per isolate
  end
  W->>T: GET /tasks?project_id=...
  opt metadata older than 10 minutes
    W->>T: GET /sections and GET /projects/:id/collaborators
  end
  T-->>W: tasks, sections, people
  W-->>Frame: project, items, sections, people, updated
  Frame->>Frame: store items or metadata only if the JSON changed
```

Reading a list: tasks are re-fetched every poll while the project name map and metadata are cached per isolate.

## Frame

### State and polling (`dashboard/src/lib/state.svelte.js`)

`lists.todo` and `lists.groceries` hold `items`, `sections`, `people`, `project` and `error`, seeded from localStorage (`frame-todo`, `frame-groceries`, `frame-todo-meta`, `frame-groceries-meta`) at boot so the lists still show while the network is down. `loadList(name)` goes through the shared `single()` in-flight guard and only assigns `items`, or the metadata, when `changed()` reports a difference, so an unchanged poll skips both the state update and the localStorage write; a successful load clears `error`. See [app shell](../frontend/app-shell-state-and-polling.md).

Polling follows what is on screen: Tasks are polled every minute while the dashboard is showing and not idle (Home and the Tasks tab both need them), Groceries every minute only while the Groceries tab is open and not idle. `App.svelte` loads a list immediately when its tab opens (which is how Groceries is fresh on arrival), `exitIdle()` reloads Tasks when the clock screen is dismissed, and `resume()` reloads whichever list the current tab needs after the TV app comes back.

### Write paths

All edits are optimistic in the frame and hit the Worker's list routes:

- **Complete** — `completeItem(name, item)` removes the row from `lists[name].items` at once, then posts `/api/lists/:list/:id/done`. On success it calls `remember(name, list.items)` so the next poll compares against the optimistic list. On failure it puts the row back at the top of the list and sets `list.error` to `Couldn't complete "<content>": <message>`.
- **Add** — `addItem(name, content)` posts `{content}` (no description from the frame) and appends the Worker's `{id, content}` response, then remembers it. The appended row therefore has no due date, section or note until the next poll brings the real shape back. On failure it sets `list.error` to `Couldn't add "<content>": <message>` and returns `false`.
- **Bulk add from a recipe** — `addToGroceries(recipe, ingredients)` sends every ingredient the user did not tick off as one `{items: [...]}` POST, each with `description: "For: <recipe title>"`, and appends the returned items immediately with their notes attached locally. It has no try/catch, so a failure propagates to `RecipePage`'s `act()` wrapper and appears as a "Something went wrong: …" toast instead of a list error.
- **Demo mode** — lists come from `dashboard/src/lib/demo.js` and edits never reach Todoist (each function returns before any request). `setSetting('demo', …)` nulls both lists' items, `forget()`s the four cache keys so real data redraws, and reloads both lists.
- **Errors on screen** — `list.error` is rendered as a single line under the List header in `List.svelte`, and in Home's Tasks footer, where it also offers a Retry button. A message matching `/TODOIST_TOKEN/` is replaced by "Todoist isn't connected yet." in both places. A failed write sets the same `list.error`, so it stays visible until the next successful `loadList` clears it.

```mermaid
sequenceDiagram
  participant Row as TaskRow
  participant S as state.svelte.js
  participant W as Worker
  participant T as Todoist
  Row->>Row: tap fills the ring for 350 ms
  Row->>S: ondone item, calls completeItem
  S->>S: remove row at once
  S->>W: POST /api/lists/:list/:id/done
  W->>T: POST /tasks/:id/close
  alt Todoist accepts
    T-->>W: 204
    W-->>S: ok true
    S->>S: remember the optimistic list
  else Todoist refuses
    W-->>S: 502 with the error message
    S->>S: put the row back on top and set list.error
  end
```

Completing an item: the row disappears before the request and returns with an error message if Todoist refuses.

### Rendering (`dashboard/src/views/List.svelte`, `dashboard/src/components/TaskRow.svelte`)

- The header shows `list.project` (the Todoist project name) or the tab title, plus a count; Tasks count "tasks" and Groceries "items". The Add button opens an inline field that stays open for several additions in a row, keeps the draft when the save fails, and closes with Done.
- Tasks without a section, or with a section id the metadata doesn't know, come first, unlabelled, like Todoist's list view: a full-width card above the Tasks board (flowing into up to three columns as it grows) or the first group in Groceries.
- **Tasks** (`board=true`) shows one card per section in Todoist order, including empty ones (rendered as "No tasks"), so it mirrors Todoist; the board scrolls horizontally once there are more than four sections. **Groceries** shows one card whose items flow in three columns under section headings (aisles), skipping empty sections. Sections are bucketed in a single pass over the items.
- An empty list that has loaded shows a dedicated card ("All done" / "Grocery list is empty") instead of the groups.
- `TaskRow` shows a ring that fills for 350 ms before the row goes (so a tap feels confirmed) and ignores repeat taps meanwhile; the row is a single button labelled "Complete <content>", with the assignee's `Avatar` when the item has one and a small grey line combining the due label (`Overdue` in red, else Today/Tomorrow/short date), the section name and the note joined with " · ". `List.svelte` passes `person` but not `section` (its headings carry that) and turns off row separators with `lines={false}`; Home passes both `person` and `section` and keeps the separators.

Home reuses the same `TaskRow` and `completeItem('todo', …)` handler for its Tasks widget, so completing a task there also updates the shared list; when a refresh fails with items already cached, Home labels them a saved list and offers Retry.

## Tests

`dashboard/worker/api.test.js` drives the Worker against a fake Todoist API (two pages of projects, tasks with subtasks and due dates, sections and collaborators) and covers: the dashboard key being required while assets stay open, project lookup across pages with Todoist order and hidden subtasks, dated-first ordering with overdue on top, sections in Todoist order and assignees, add and complete (including the `project_id` and the `/close` call), the 404 for an unknown list and the 503 for a missing token, and the bulk add from a recipe with its descriptions. A separate test calls `sortTasks` directly for the `note` rules (first non-empty line, ellipsis past 120 characters, none when the description is empty). See [tests](../testing/tests-and-verification.md).
