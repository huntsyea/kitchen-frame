---
type: reference
title: Recipes (Explore, Saved, Groceries)
description: The Recipes tab browses TheMealDB categories and random picks, stores saved recipes (from agents or Explore) in KV with copied photos, and sends a recipe's missing ingredients to the Todoist grocery list.
tags: [recipes, themealdb, kv, groceries, agents, svelte]
verified:
  - by: openwiki/0.7.2
    at: 2026-12-29T18:01:38.058Z
sources:
  - id: openwiki-source-136e4998beec00d02c60296f
    resource: repo://dashboard/src/lib/api.js
  - id: openwiki-source-e12fdae11ea7713285efd699
    resource: repo://dashboard/src/lib/format.js
  - id: openwiki-source-3a4039a222339b2ae26827c1
    resource: repo://dashboard/src/lib/state.svelte.js
  - id: openwiki-source-e23f10edc2b18bc6bf441d7b
    resource: repo://dashboard/src/views/RecipePage.svelte
  - id: openwiki-source-b71f48d25054178a3449df1f
    resource: repo://dashboard/src/views/Recipes.svelte
  - id: openwiki-source-47e567cb98956edcb53bcbd3
    resource: repo://dashboard/worker/api.test.js
  - id: openwiki-source-93f607093c26733ac1476b93
    resource: repo://dashboard/worker/images.js
  - id: openwiki-source-761c8b9c5f5e1234a74d94a4
    resource: repo://dashboard/worker/index.js
  - id: openwiki-source-3d87a5bdd7a2737ed75505a1
    resource: repo://dashboard/worker/recipes.js
generated: { by: "openwiki/0.7.2", at: "2026-12-29T18:01:38.058Z" }
---

# Recipes (Explore, Saved, Groceries)

The Recipes tab has two panes:

- **Explore** browses [TheMealDB](https://www.themealdb.com) by category, plus **Surprise me** for a
  random recipe.
- **Saved** lists recipes stored by this project: sent by AI agents (with `AGENT_TOKEN`) or saved
  from Explore with the **Save** button.

On a recipe page the family taps ingredients they already have; **Add N to Groceries** puts the rest
on the Todoist grocery list, each item noting which recipe it is for.

## Server (`dashboard/worker/recipes.js`)

Routes are wired in `dashboard/worker/index.js` (see [routing and auth](../worker/routing-auth-and-caching.md)):

| Route | Who | What |
| --- | --- | --- |
| `GET /api/recipes/explore?c=<category>` | frame | cards for a category |
| `GET /api/recipes/explore?id=mdb:<id>` | frame | one full recipe |
| `GET /api/recipes/explore?random=1` | frame | a random full recipe |
| `GET /api/recipes` | frame | saved recipes (full) |
| `POST /api/recipes` | frame key or `AGENT_TOKEN` | save one |
| `DELETE /api/recipes/:id` | frame | remove one and its photo |
| `GET /api/recipes/:id/image` | frame (`?key=`) | a saved recipe's photo |

Everything except `POST /api/recipes` with an agent token sits behind the shared frame check; the
image route is the one recipe route an `<img>` can reach with `?key=` instead of a header.

### Explore

`fromMealDB` turns TheMealDB's flat `strIngredient1..20` / `strMeasure1..20` fields into
`{name, measure}` ingredient objects and splits `strInstructions` into steps, stripping
"STEP 1." / "2)" style prefixes. Empty ingredients are dropped. Recipe ids are prefixed `mdb:`; the
`id` lookup strips that prefix again before calling TheMealDB. Photos are referenced at
TheMealDB's sized variants: `/medium` (350 px) for grid cards and `/large` (500 px) for the recipe
page, which match the frame's 1.5× screen. The grid photos load straight from TheMealDB, whose
certificate chain the frame trusts, so they cost no Worker requests.

Upstream fetches use `cf.cacheTtl` of a day, and the Worker answers category and id lookups with
`Cache-Control: private, max-age=86400`, so the frame's own HTTP cache absorbs repeat visits.
Random picks are returned with `no-store`.

`HIDDEN` (Vegetarian, Vegan) is the household's exclusion list: those categories return no cards,
and `?random=1` re-rolls up to six times past a hidden category.

### Saved

Saved recipes are one KV value (`recipes`), kept newest-first, capped at `MAX_SAVED` (300).
`cleanRecipe` normalises input from agents or the frame: title ≤120 characters; up to 60 ingredients
(strings or `{name, measure}`, name ≤200 chars, measure ≤80); up to 60 steps (≤1500 chars each);
optional servings, time, http(s) source, `from`, tags (≤8), category and `ref`. Anything else in the
posted JSON — `thumb`, `area`, `video` from an Explore recipe, for instance — is dropped. A title
and at least one ingredient or step are required. Saving a recipe whose `ref` (e.g. `mdb:52772`
from Explore) already exists returns the existing id with `existing: true` instead of duplicating
it.

The photo is copied at save time (best effort): an https JPEG/PNG/WebP up to 3 MB is fetched,
resized once to 640 px wide with the Images binding (`dashboard/worker/images.js`, shared with
[photos](../feeds/photos-and-slideshow.md)), and stored as `recipe-image:<id>` with its content
type in KV metadata; the entry gets `hasImage: true`. Storing the photo means it keeps working if the
source site changes and the frame never fetches arbitrary sites. The image route serves it with
`Cache-Control: private, max-age=604800, immutable`. Deleting a saved recipe removes both the list
entry and its image.

Unlike Explore, the saved list is answered with the Worker's default `no-store` cache header, so the
frame always refetches it rather than being served a stale copy by its own HTTP cache.

### Agent POST contract

Agents post to `POST /api/recipes` with `Authorization: Bearer $AGENT_TOKEN`. The agent token can
only save recipes; it cannot list, read or delete them (see [routing and auth](../worker/routing-auth-and-caching.md)).

```sh
curl -X POST "$KITCHEN_FRAME_URL/api/recipes" \
  -H "Authorization: Bearer $KITCHEN_FRAME_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title": "Sheet-pan lemon chicken", "from": "Claude", "time": "40 min", "servings": 4,
       "image": "https://example.com/photo.jpg", "source": "https://example.com/recipe",
       "ingredients": [{"name": "Chicken thighs", "measure": "2 lb"}, "3 lemons"],
       "steps": ["Heat the oven to 425°F.", "Roast 35 minutes."]}'
```

- `title` (≤120 characters) is required.
- `ingredients` and/or `steps` are required: up to 60 each. Ingredients may be strings or
  `{name, measure}`; steps are plain strings (any numbering is added by the UI).
- Optional: `image` (https JPEG/PNG/WebP ≤3 MB, copied and resized at save time), `servings`,
  `time`, `source` (http URL), `from` (shown as "Saved by …"), `category`, `tags` (≤8), `ref`.
- Response: `201 {"id": "..."}`. `400` for missing title or no ingredients/steps, `401` for a
  wrong token, `429` when 300 recipes are saved. A duplicate `ref` returns `200 {"id": "...", "existing": true}`.

The agent skill lives at `~/.agents/skills/kitchen-frame-recipe` (outside this repo). It extracts
schema.org Recipe JSON-LD from a link, previews the result, and posts with `$KITCHEN_FRAME_URL` /
`$KITCHEN_FRAME_TOKEN`. `docs/recipes.md` in this repo is the human-readable contract for that skill.

## Write paths

Both writes the Recipes tab makes go through the same Worker: saving copies the photo into KV
before the list entry is written, and adding to Groceries is a single bulk Todoist call. The frame
reloads the saved list afterwards in both directions (save and delete).

```mermaid
sequenceDiagram
    participant Frame
    participant Worker
    participant KVStore as KV
    participant Todoist

    Frame->>Worker: POST /api/recipes with Explore recipe and ref
    Worker->>KVStore: read recipes list
    alt ref already saved
        Worker-->>Frame: 200 with existing id
    else new recipe
        Worker->>KVStore: put recipe-image id after resize
        Worker->>KVStore: put recipes list newest first
        Worker-->>Frame: 201 with new id
    end
    Frame->>Worker: GET /api/recipes
    Worker-->>Frame: saved list no-store

    Frame->>Worker: POST /api/lists/groceries with items
    Worker->>Todoist: create one task per needed ingredient up to 40 in parallel
    Todoist-->>Worker: task ids
    Worker-->>Frame: created items
    Frame->>Frame: append items with the recipe note
```

The save and grocery write paths between the frame, the Worker, KV and Todoist.

## Frame

### Tab structure (`dashboard/src/views/Recipes.svelte`)

- `CATS` is a fixed, deliberately ordered category list (weeknight proteins first, dessert last;
  Goat is left out, Miscellaneous is labelled "Other"), so no category request is needed.
- Each pane (Explore, Saved) is created the first time it is shown and then kept, stacked and
  toggled with `visibility: hidden`. Switching between them does not rebuild cards, re-decode
  photos or lose scroll position. The pane last used is remembered in `localStorage`
  (`frame-recipes-mode`), so the tab reopens on it.
- Opening a recipe renders `RecipePage` as an overlay above the hidden grid, so **Back** restores the
  exact scroll position. The page opens instantly with the card's title and already-loaded photo
  (`loading: true`) and fills in ingredients and steps when the full recipe arrives, ignoring a
  late response if another recipe was opened meanwhile.
- Category card lists are memoised per session and the last category is kept in `localStorage`
  (`frame-recipes-cards`), so the grid draws immediately when the tab opens.
- Saved recipes are fetched when the Recipes tab mounts and again when the Saved pane is switched
  on. There is no polling: `loadRecipes()` shares one request in flight across callers
  (`single('recipes', …)`), and the list is only assigned when the payload differs from the last
  one (`changed('recipes', …)`), so an unchanged Saved pane does not redraw. The last good list is
  cached in `localStorage` (`frame-recipes`) and shows on an offline boot.
- Saved cards show the stored image route when the entry has `hasImage`, otherwise a plain card
  with a utensils icon; the sub-line reads `category · from <agent>` when either is set.
- The grid is five square cards per row; photos fill each card with the title on a dark fade,
  lazy-load, decode asynchronously and fade in; cards use `content-visibility: auto`.

### Recipe page (`dashboard/src/views/RecipePage.svelte`)

Three columns: photo and meta, the ingredient checklist ("Tap what you already have"), and
numbered steps. `have` is a local set of ticked ingredient indices, so `needed` shrinks as items
are crossed off, and the Add button is disabled when nothing is left.

The page's action and photo depend on the recipe's identity:

- A recipe that came from Explore carries an `mdb:` id. A saved copy matching that id or its `ref`
  turns the button into a "Saved" indicator; otherwise **Save** posts the Explore recipe through
  `saveRecipe()` — the frame adds `ref: <mdb id>` so the Worker's de-duplication applies — and then
  reloads the saved list.
- A saved recipe is recognised by its `savedAt` field and offers **Remove**, which drops the entry
  from local state immediately, sends `DELETE /api/recipes/:id`, and reloads the list. Its photo
  comes from `/api/recipes/:id/image` (with the key in the URL) when `hasImage`, not from the
  original site.
- The meta line joins category, area, time and "Serves N"; `from` is shown as "Saved by …".

Displayed titles go through `recipeTitle()` (`dashboard/src/lib/format.js`), which removes
parenthesised asides: "Algerian Kefta (Meatballs)" → "Algerian Kefta". It is used on cards, on the
recipe page heading, and when composing the grocery note.

### Adding to groceries

`addToGroceries()` in `dashboard/src/lib/state.svelte.js` turns each still-needed ingredient into a
Todoist task `name (measure)` (or just `name` when there is no measure) with the description
`For: <recipe title>`, and sends them in one bulk `POST /api/lists/groceries {items:[…]}` (the
Worker adds up to 40 in parallel; see [Todoist lists](../feeds/todoist-lists.md)). The returned ids
are appended to the local grocery list with the description as a `note`, which the Groceries tab
shows in small grey text under the item. In demo mode the call is skipped and nothing reaches
Todoist.

## Tests

`dashboard/worker/api.test.js` covers TheMealDB normalisation and sized thumbnails, saving via agent
and frame tokens, image storage, `ref` de-duplication, the bulk grocery add with descriptions, and
the hidden-category rules for Explore and random. See [tests](../testing/tests-and-verification.md).
