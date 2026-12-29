---
type: reference
title: TV packaging, signing and install
description: The tizen/ release path — how build.mjs assembles dashboard/dist-tv into a signed W3C widget with per-build config.xml access rules, how the author and distributor certificates are made and why the author key is the app's identity, how install.mjs installs and upgrades over SDB, the keyless TizenBrew module, and the on-device checklist with its unresolved checks.
tags: [tizen, packaging, signing, certificates, install, sdb, tizenbrew, secrets]
verified:
  - by: openwiki/0.7.2
    at: 2026-12-29T18:01:38.058Z
sources:
  - id: openwiki-source-ea70eb6c045047448e446296
    resource: repo://.gitignore
  - id: openwiki-source-2eadf69dd6a3da7f4e78dd11
    resource: repo://dashboard/src/platform/tv/config.js
  - id: openwiki-source-ecaa1558635a0557e07091ed
    resource: repo://dashboard/src/platform/tv/main.js
  - id: openwiki-source-a4068993d3e5332a3eacbd1e
    resource: repo://dashboard/src/platform/tv/public/boot.js
  - id: openwiki-source-c8d706756ac0bfc15087677b
    resource: repo://dashboard/src/platform/tv/public/frame-config.js
  - id: openwiki-source-f46d6e084d657bbf2c9dbefb
    resource: repo://dashboard/src/platform/tv/tizen.js
  - id: openwiki-source-c9b448ffc3cf67e022757775
    resource: repo://tizen/build.mjs
  - id: openwiki-source-7f0b8cb3f8e7dca9d85b78c6
    resource: repo://tizen/DEVICE-CHECKS.md
  - id: openwiki-source-c4d941d1bd4972d17e1b8822
    resource: repo://tizen/install.mjs
  - id: openwiki-source-09d7aff17194de2729356fc5
    resource: repo://tizen/lib/signing.mjs
  - id: openwiki-source-24492c802453cfaef7d55199
    resource: repo://tizen/lib/zip.mjs
  - id: openwiki-source-80cb96fea39761ea7e25c13f
    resource: repo://tizen/README.md
  - id: openwiki-source-73ec7d15db653bfe66ca0954
    resource: repo://tizen/tizenbrew.mjs
  - id: openwiki-source-af76bee2b26ba592be1d08d4
    resource: repo://tizen/tools/drive.mjs
generated: { by: "openwiki/0.7.2", at: "2026-12-29T18:01:38.058Z" }
---

# TV packaging, signing and install

`tizen/` turns the Chromium 76 build of the dashboard (`dashboard/dist-tv/`) into something a
Samsung TV will accept: a signed W3C widget installed over the TV's developer connection. It holds
four jobs, each in its own file:

| Job | Entry point |
| --- | --- |
| Assemble, sign and zip a `.wgt` | `tizen/build.mjs` with `tizen/lib/signing.mjs` and `tizen/lib/zip.mjs` |
| Install, launch, debug and uninstall over SDB | `tizen/install.mjs` |
| Build the keyless TizenBrew module | `tizen/tizenbrew.mjs` |
| Drive the TV build over the DevTools protocol | `tizen/tools/drive.mjs` |

What the packaged app *does* at runtime — remote handling, scaling, lifecycle, the Connect panel —
is [the TV app runtime](tv-app-runtime-and-remote.md). The `tizen/` sources are `tizen/README.md`
(the full operator notes), `tizen/DEVICE-CHECKS.md` and `tizen/tv.vars.example`.

## The build-to-install pipeline

`node tizen/build.mjs` is the only way a `.wgt` is produced; `node tizen/install.mjs` never builds.
`tizen/package.json` wraps it as `npm run build` and `npm run build:demo`, adds `npm run tizenbrew`,
and is the single source of the `version` that lands in `config.xml`, the manifest and the TizenBrew
tarball. Building needs Node 22+ and `openssl`.

```mermaid
flowchart TD
  Vars["tizen/.tv.vars"] --> Gate{"FRAME_URL set, or demo flag?"}
  Gate -- "no" --> Abort["exit 1, no tv.vars and no demo flag"]
  Gate -- "yes" --> TvBuild["npm run build:tv in dashboard, output dashboard/dist-tv"]
  TvBuild --> Assemble["Collect dist-tv files, then add frame-config.js, webapis script in index.html, icon.png, config.xml"]
  Assemble --> Material["signingMaterial in tizen/.signing, author key and distributor chain"]
  Material --> AuthorSig["author-signature.xml over the app files"]
  AuthorSig --> AuthorCheck["verifySignature, digests and RSA"]
  AuthorCheck --> DistSig["signature1.xml over the author signature plus the app files"]
  DistSig --> DistCheck["verifySignature"]
  DistCheck --> Wgt["lib/zip.mjs, deterministic WGT, mode 600"]
  Wgt --> Manifest["KitchenFrame manifest.json with per-file SHA-256"]
  Wgt --> Push["install.mjs, sdb push to the TV and vd_appinstall"]
  Push --> Registry{"0 applist lists KtchnFrm01.KitchenFrame?"}
  Registry -- "no" --> Reject["throw, with the TV output logged in tizen/dist/logs"]
  Registry -- "yes" --> Run["execute, or debug launch with a forwarded DevTools port"]
```

The pipeline from `frame-config.js` through signing to an installed app: the build refuses to start
without a Worker URL unless `--demo` is passed, both signatures are re-verified before the package
is written, and the installer confirms the result in the TV's own app registry.

## What `build.mjs` assembles

1. **The TV build.** `npm run build:tv` in `dashboard/` (`vite.tv.config.js`) writes
   `dashboard/dist-tv/` — one classic script, one stylesheet, relative paths, Chromium 76. Every
   file under it is collected with forward-slashed relative paths.
2. **`frame-config.js`.** Written from `tizen/.tv.vars`. Its first line is a comment saying either
   `Contains the Worker key: keep the package private.` or `No Worker key.`, and the body is
   `window.FRAME_CONFIG = {...}` with `api` (the Worker *origin*), `key`, optional `haUrl`/`haToken`
   (only when both are set), `diag`, and optional `probe`. `platform/tv/config.js` reads this file
   before any app module runs.
3. **`index.html`.** The one edit to the Vite output: a
   `<script src="$WEBAPIS/webapis/webapis.js"></script>` tag is inserted immediately before the
   `frame-config.js` tag, because Samsung's product API (including screen-saver control) is served
   from that special TV path.
4. **`icon.png`**, copied from `tizen/icon.png`.
5. **`config.xml`**, generated — see below.

The app identity is constant across builds: package id `KtchnFrm01`, app id `KtchnFrm01.KitchenFrame`,
widget id `https://github.com/huntsyea/kitchen-frame/tv`, `version` read from `tizen/package.json`,
`tizen:profile` `tv-samsung`, `required_version` 6.0, `viewmodes="maximized"`, content `index.html`.
Two privileges only: `http://tizen.org/privilege/internet` and
`http://tizen.org/privilege/tv.inputdevice` (remote key registration). `<tizen:setting>` disables the
context menu, background support and encryption, sets landscape orientation and `hwkey-event="enable"`.

Those two ids are duplicated as literals in `build.mjs` and `install.mjs` — there is no shared
constant — so renaming the app, or changing `version` expectations, means editing both. Renaming the
package id would also orphan the installed app: the registry check and uninstall both key off
`KtchnFrm01`, so the old package would have to be removed by hand on the TV.

### `config.xml`: access rules and CSP, keyed vs demo

The allow-list is computed from whether the build has a Worker (`api`), not from a flag:

| | Keyed build | `--demo` build |
| --- | --- | --- |
| `<access origin>` | the Worker origin, `wss://<worker host>`, `https://www.themealdb.com`, and Home Assistant's origin plus its `ws`/`wss` form when set | a single `origin="*"` with `subdomains="true"` |
| `img-src` | `'self'` `data:` `blob:`, Worker origin, `https://www.themealdb.com`, Home Assistant | `'self'` `data:` `blob:`, bare `https:`, `https://www.themealdb.com` |
| `connect-src` | `'self'`, Worker origin + `wss://<worker host>`, Home Assistant origin + ws form | `'self'`, `https: wss:` |
| Everything else | `script-src 'self'`, `style-src 'self' 'unsafe-inline'`, `media-src 'none'`, `object-src 'none'`, `frame-src 'none'`, `base-uri 'none'`, `form-action 'none'` | identical |

The reasoning is privacy-shaped: a keyed package may only reach the Worker it carries, the meal
photos and (if configured) Home Assistant; a keyless package has to accept whatever address is typed
into the Connect panel, so it must allow any https/wss host — and it carries no key, which is what
makes that acceptable. `object-src 'none'` is what breaks screen-saver control on the TV (see
[open checks](#open-checks)).

### Build variants

| Variant | Output | What changes |
| --- | --- | --- |
| default (keyed) | `tizen/dist/KitchenFrame.wgt` | `FRAME_URL` required and must be `https:`; `frame-config.js` carries `api`/`key`; CSP and `<access>` narrowed |
| `--demo` | `tizen/dist/KitchenFrame-demo.wgt` | `.tv.vars` is not read at all (`vars = {}`, so no `FRAME_URL`, key or Home Assistant); open CSP; demo data until the Connect panel supplies an address and key on the TV |
| `--resident` | same file names | Adds `<tizen:metadata key="http://samsung.com/tv/metadata/multitasking.support" value="force"/>`. Experimental, and off by default |
| `--diag` | same file names | Sets `diag: true` so the on-screen diagnostics overlay starts on |
| `--probe=<https url>` | same file names | Adds `probe`, which the overlay fetches to report whether a cross-origin request from the packaged app is readable |

Two details that matter operationally:

- **`diag` is always written**, as `true` only when `--diag` is passed or (in a keyed build)
  `FRAME_DIAG=1` is set. A plain build therefore turns a previously enabled overlay back off instead
  of leaving it stuck on, because `platform/tv/config.js` copies whatever `diag` says into
  `localStorage` on every start.
- **`--probe` is a demo-build instrument.** It is a bare cross-origin fetch, so it is only
  informative against a package whose CSP allows that host — which is why the checklist pairs it
  with `--demo`. `build.mjs` only checks that the URL parses; it does not add the probe origin to
  `<access>` or `connect-src`.

## Signing: the author key is the app's identity

`tizen/lib/signing.mjs` produces W3C widget signatures in Tizen Studio's format with RSA-SHA512,
in two layers:

1. **Author** (`author-signature.xml`) over the app's files, signed with a key made on this machine
   and certified by the public **Tizen Developers CA**.
2. **Distributor** (`signature1.xml`) over the app files *plus* the author signature, signed with
   Tizen's public SDK distributor certificate (the legacy `sdk-public` chain that this TV's developer
   mode already accepted for TizenBrew and the Home launcher).

`build.mjs` then re-verifies both before zipping. `verifySignature()` re-derives each file digest and
the RSA signature over the canonical `<SignedInfo>` using the certificate embedded in the signature,
and checks that the reference count matches the file list — so a format slip, a stale digest or a
missing file fails on the build machine instead of on the TV. It does not evaluate the chain or
expiry; that is the TV's part.

### Certificates and key material

All of it lives under `tizen/.signing/` (gitignored, directory mode 700):

| File | Origin | Notes |
| --- | --- | --- |
| `sdk/developer-ca.pem`, `sdk/developer-ca-key.pem` | downloaded once from `download.tizen.org` (`certificate-generator_0.1.4_ubuntu-64.zip`) and checked against a pinned SHA-256 | public test material, so the CA key is stored decrypted for `openssl x509 -CAkey` |
| `sdk/distributor-key.pem`, `sdk/distributor-chain.pem` | extracted from the SDK's `distributor/sdk-public` PKCS#12 | signer sorted ahead of its CA |
| `author-key.pem` | generated with `openssl genrsa 2048` on first build, mode 600 | **the app's identity — back it up** |
| `author-cert.pem` | CSR (`CN=Kitchen Frame TV`) signed by the Developers CA on first build | `CA:FALSE`, `keyUsage=digitalSignature`, `extendedKeyUsage=codeSigning`, random serial, validity capped at the CA's own expiry |

The signature XML itself is checked against a pinned digest for the fixed `<SignatureProperties>`
block (`KNOWN_PROP_DIGEST`) before signing, so the `<Object Id="prop">` the TV expects is never
hand-tuned twice.

Two mechanical notes about first use: extracting the SDK bundle shells out to `unzip` as well as
`openssl`, and each file is created only when it is missing. Missing `author-key.pem` regenerates the
key without touching an existing certificate, which breaks the pair — the next build then fails in
its own `verifySignature()` check rather than on the TV. Back the two author files up together.

### Key handling and privacy

- **A keyed `.wgt` contains the Worker key.** `frame-config.js` inside the package holds
  `FRAME_KEY`, so the package is exactly as private as the key. `build.mjs` writes the `.wgt` into
  `tizen/dist/` with mode 600, and `tizen/dist/`, `tizen/.signing/`, `tizen/.tv.vars` and
  `dashboard/dist-tv/` are all gitignored. Never share, publish or commit it. The
  `.manifest.json` records `keyIncluded`, so a package can be identified without opening it.
- **`--demo` and TizenBrew packages carry no key at all.** `tizenbrew.mjs` aborts unless the copied
  `frame-config.js` matches the empty `window.FRAME_CONFIG = {}` placeholder, so a key cannot reach
  a public module.
- **The author key must be backed up.** The TV accepts an update only from the same author key.
  Losing `tizen/.signing/author-key.pem` or `author-cert.pem` means uninstalling the app — and
  losing its saved settings and stored key — before the next install.
- **Expiry.** The author certificate is capped at the Tizen Developers CA's `validTo`
  (2027-01-01), so installs and updates signed this way are expected to be refused after that date.
  An already-installed app is not expected to stop, but that is unverified. Continuing past the date
  means signing with a Samsung certificate issued for this TV's DUID (Tizen Studio Certificate
  Manager → Samsung) — a different author key, therefore a fresh install.
- No partner-level signing is needed: the app requests no partner privileges.

## Packaging (`lib/zip.mjs`)

A minimal deterministic ZIP writer: deflate level 9 with a store fallback when deflation does not
help, UTF-8 names, a fixed DOS timestamp of 2026-01-01, Unix `-rw-r--r--` modes, and CRC-32s from
`node:zlib`. Identical inputs produce identical bytes. The archive holds `author-signature.xml`
first, then `signature1.xml`, then the app files.

Next to the `.wgt`, `build.mjs` writes `KitchenFrame.manifest.json` (or
`KitchenFrame-demo.manifest.json`) containing `appId`, `packageId`, `version`, `bytes`, the package
`sha256`, `worker` (null for demo), `keyIncluded`, `homeAssistant`, `resident`,
`authorCertificateExpires`, and a per-file `{path, bytes, sha256}` list covering both signatures.
This is the record of exactly what was installed and when the author certificate lapses.

## Install, launch, upgrade and rollback

`node tizen/install.mjs` talks to the TV over SDB. It needs the TV in Developer Mode with the build
machine's IP as Host PC IP. `SDB=` picks the binary (default `sdb` on `PATH`); `TV=<ip[:port]>` comes
from the environment or `TV=` in `tizen/.tv.vars`, and a bare IP gets port 26101 appended. It runs
`sdb connect` first and refuses to continue unless `sdb devices` lists that target.

The governing principle is in the file's own header: **every step is checked against the TV's app
registry, because an SDB exit code alone does not prove anything on this TV.** Installing and
debug-launching are therefore two invocations — `--debug` skips the install step, so the sequence is
build, install, then `--debug`.

| Flag | What it does |
| --- | --- |
| (none) | Pushes the `.wgt` to `/home/owner/share/tmp/sdk_tools/KitchenFrame.wgt`, runs `0 vd_appinstall KtchnFrm01 <remote>`, requires `install completed` without `install failed`, then confirms `KtchnFrm01.KitchenFrame` appears in `0 applist` |
| `--demo` | Installs `KitchenFrame-demo.wgt` instead of `KitchenFrame.wgt`; requires the file to exist and points at `node tizen/build.mjs` if not |
| `--launch` | Install, then start it with `0 execute KtchnFrm01.KitchenFrame` |
| `--launch-only` | Skip the install, just `0 execute` |
| `--debug` | Skip the install; run `0 debug <app id>` with a 30 s timeout, parse the port from the answer, `sdb forward` it and print the DevTools URL. `--debug` does **not** install |
| `--uninstall` | `sdb uninstall KtchnFrm01`, then verify the app is absent from `0 applist` |

`--debug` has hung on this firmware before, which is why the timeout exists, why a timeout message
points at `--launch-only` plus the on-screen diagnostics overlay, and why the diagnostic overlay
exists at all. Every install, uninstall and debug attempt leaves its raw TV output in
`tizen/dist/logs/<timestamp>-<step>.log`; an install failure message names that file.

### Upgrade, rollback, removal

- **Upgrade** is: bump `version` in `tizen/package.json`, rebuild, install again. Because the app id
  and author key are unchanged, the TV replaces the installed package and saved settings survive.
  A demo build and a keyed build install over each other the same way (the same app id and author
  key), which is how `tizen/DEVICE-CHECKS.md` swaps between them.
- **There is no rollback command.** `install.mjs` performs no version comparison of its own: it
  pushes whatever package it was pointed at, and the TV's acceptance of a same-author package is the
  whole mechanism. Rolling back therefore means rebuilding the older version and installing it the
  same way, without a check here that the TV will treat that as an update rather than a refusal. If
  the author key has changed or the certificate has expired, installs are refused and the only way
  forward is `--uninstall` first, which destroys the app's stored settings and key.
- **Uninstall** (`--uninstall`, or Apps → Settings → Kitchen Frame → Delete on the TV) removes the
  app and its stored key and settings. Nothing the app does persists outside its own storage.
- **Failure modes to check first:** an install rejected by the TV is in `tizen/dist/logs/`;
  `Invalid certificate chain` points at the author key or its expiry; a blank app shows
  `Couldn't start: …` on screen (from `platform/tv/public/boot.js`) and reloads up to three times
  before giving up.

The app appears in Apps as **Kitchen Frame**, opens like any other app, and changes no routing,
startup settings or other apps on the TV.

## TizenBrew: distribution without a key

`node tizen/tizenbrew.mjs` builds the *same* TV bundle as a TizenBrew application module — an npm
tarball `tizen/dist/kitchen-frame-tv-<version>.tgz` plus the staged tree in
`tizen/dist/tizenbrew/`. Its `package.json` declares `packageType: "app"`, `appName: "Kitchen Frame"`,
`appPath: "app/index.html"` and `keys: MEDIA_KEYS` (the Tizen key names the TV layer registers
through `tizen.tvinputdevice` for play/pause/stop, CH±, the red colour key and digits 1–6, imported
from `platform/tv/tizen.js`).

TizenBrew 2.x loads modules by name, `npm/<package>` or `gh/<user>/<repo>`, fetching every file from
`cdn.jsdelivr.net` and serving it on `http://127.0.0.1:8081/module/…`. Three consequences shape the
TV work:

- **Installing means publishing.** The module has to be a public npm package or a public GitHub repo.
  The script builds the tarball and **publishes nothing**.
- **No Worker address or key, ever.** The module starts in demo mode and the Connect panel (Red key)
  takes the address and key on the TV, storing them on that device only. The build asserts the
  placeholder `frame-config.js` before packaging.
- **Shared storage.** Every TizenBrew app module runs on that single origin, so any other module
  added there could read a stored key. The `.wgt` remains the path for daily use; a TizenBrew module
  also isn't a standalone app — it needs internet to load and TizenBrew running.

## On-device checks and recording results

`tizen/DEVICE-CHECKS.md` is the checklist and the results record. It is deliberately short: run it in
a window agreed with whoever else is using the TV, and note per step what changes on the device and
how to undo it.

The prepared instrument is a diagnostics build:

```sh
node tizen/build.mjs --demo --diag --probe=https://<worker>/api/weather
```

`--demo` keeps the CSP open so the probe is meaningful, `--diag` turns the overlay on, and the probe
answers the one architectural question the whole TV path depends on: whether the TV applies CORS to
a packaged app. The overlay's extra lines come from `tvChecks()` in `platform/tv/main.js` — `tizen`
and `webapis` presence, the zoom, the last key code, the start time, a count of returns from the
background and the probe result — so every checklist item is readable on the TV even when the debug
launch misbehaves.

`tizen/tools/drive.mjs` drives either a desktop Chromium 76 at 1920×1080 (a stand-in that catches
what the old engine refuses, but has no Tizen APIs or Samsung fonts) or the app attached over the
forwarded DevTools port. Step scripts are arrays of `["key", …]`, `["shot", …]`, `["eval", …]`,
`["wait", ms]`; on the TV, use `eval` steps, because `Page.captureScreenshot` does not answer on
this firmware and `shot` steps hang.

### What the recorded runs established

The keyed build was accepted by the TV, reached its first screen with no script errors on Chromium
76.0.3809.146 (Tizen 6.0, 1920×1080 page, zoom 1.5), and the Worker worked unchanged from the
packaged app's `file://` origin — a request without the key came back as a readable 401, so no CORS
change was needed. A physical remote started the slideshow, DevTools-driven keys covered wake, tab
switching, a recipe page and Back, a clean rebuild installed over the first build keeping its saved
settings, and the Home overlay left the app alive and visible behind it. The step-by-step results
stay in `tizen/DEVICE-CHECKS.md`.

### Open checks

- **Screen saver.** `webapis.appcommon.setScreenSaver` fails on this TV
  ("Please check dynamic library of this pepper plugin"): `webapis.js` is loaded as a plugin
  `<object>` and the package's CSP (`object-src 'none'`) blocks it. Relaxing `object-src` should fix
  it, but that is untested — so the TV's own screen saver may still cover an untouched dashboard.
  The slideshow is unaffected, and the TV's Auto Power Off applies either way.
- **Long-run memory.** The slideshow's memory over a long run has not been measured; the TV skips
  any photo over ~3.2 MP rather than decoding it, and the JS heap was ~10 MB in the first session.
- **A full background and return.** Whether the app resumes (same page, unchanged
  `performance.timing.navigationStart`) or restarts from saved state after another app was opened has
  not been established on the TV. `lifecycle.svelte.js` handles both by saving the open tab.
- **`--resident`.** `multitasking.support=force` stays off unless a cold restart proves slow enough
  to matter; if tried, confirm the installed manifest kept the metadata and that the TV does not kill
  the paused app for memory.

### Checklist discipline

Each step declares its footprint: installing adds one app (`KtchnFrm01.KitchenFrame`) and nothing
else; the debug launch takes over the screen; the keyed build replaces the demo build. No step
touches Home-key routing, startup settings, other apps or TV settings, and none needs root. To record
a new session, add a results table to `tizen/DEVICE-CHECKS.md` with the date and window, and keep
the factual counts — engine version, page size and zoom, time to first screen, whether a return from
Home resumed or restarted, memory — since `Page.captureScreenshot` does not answer on this firmware
and the overlay plus `eval` steps are what actually produce numbers there.

## Related pages

<!-- openwiki: broken internal link [../operations/build-deploy-and-configuration.md] file "../operations/build-deploy-and-configuration.md" does not exist. Fix the href or restore the target, then delete this comment. -->
- [Build, deploy and configuration](../operations/build-deploy-and-configuration.md) — `npm run
  build:tv`, the `tizen/.tv.vars` surface and the gitignored secret files
- [The TV app runtime](tv-app-runtime-and-remote.md) — `frame-config.js` consumption, the Connect
  panel, remote keys and lifecycle
<!-- openwiki: broken internal link [../overview/system-architecture.md] file "../overview/system-architecture.md" does not exist. Fix the href or restore the target, then delete this comment. -->
- [System architecture](../overview/system-architecture.md) — how the same Svelte app reaches the
  frame and the TV
<!-- openwiki: broken internal link [../testing/tests-and-verification.md] file "../testing/tests-and-verification.md" does not exist. Fix the href or restore the target, then delete this comment. -->
- [Tests and verification](../testing/tests-and-verification.md) — what is covered automatically
  (the Worker only) and what stays manual
