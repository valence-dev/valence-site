---
title: Configuration reference
description: The fields of valence.config.json, keyring.json and baseline.json, the project layout, and the .gitattributes rules that keep bundles byte-exact.
sidebar:
  order: 2
---

`plugins` is an optional array of entries, each either a project-root-relative path
or `{path, since}`, where `since` maps every method and event in that fragment to an
app bridge version — the form a **published** fragment needs, since it declares none
itself. The two are exclusive per entry. Each path points at a
`valence.plugin.json` fragment (default `[]`). Codegen and bundle merge their
types, methods and events into the app schema; the app owns the combined version.
For example: `"plugins": [{"path": "node_modules/@example/acme-scan/valence.plugin.json", "since": {"acmeScan.read": 3}}]`.
See [Writing a Valence plugin](/docs/guides/plugins/) for namespace, metadata and
store compatibility rules.

## Project layout

```
<root>/
  <web app>/                  your web app (any SPA that builds to static files)
  mobile/                     Flutter host
    pubspec.yaml              depends on `valence` (pub.dev): the whole host runtime
    lib/main.dart             ~20 lines: Valence.open(valenceConfig) + ValenceApp
    lib/valence/              handlers.dart   your own bridge methods only
                              bridge.g.dart  config.g.dart   (generated, never edited)
    assets/valence/builtin/   built-in bundle: manifest.json, manifest.json.sig, files/<sha256>
    assets/valence/seed.db    bundled SQLite seed
  valence/
    valence.config.json       app id, key id, paths, base URLs, data schemas, writable buckets
    bridge.schema.json        the bridge definition
    keyring.json              public keys {keyId: base64 raw Ed25519}, compiled into the host
    valence.mjs               the vendored CLI
  <web lib>/                  bridge.g.ts (generated) + shim.ts (yours, if you want one)
  package.json                depends on `@getvalence/bridge` (npm): the whole web client
  .valence/
    baseline.json             committed: the reviewed routes and schema, lastSeq and floor
    test-matrix.json          committed: which host test files cover each layer, read by doctor
    stack-check.md            committed: dated report of the stack versions and store policy last checked
    dist-ota/                 gitignored: signed output ready to upload
```

## `valence/valence.config.json`

```json
{
  "appId": "com.example.app",
  "keyId": "k1",
  "web": {
    "out": "web/build",
    "lib": "web/src/lib/valence",
    "routes": "web/src/routes",
    "declaredRoutes": ["/", "/schedule"],
    "entry": "index.html",
    "connect": ["https://api.example.com"]
  },
  "host": { "dir": "mobile" },
  "ota": { "base": "https://ota.example.com" },
  "sync": { "base": "https://api.example.com/sync" },
  "data": { "schedule": 2 },
  "writable": ["notes"]
}
```

| Field | Required | Meaning |
|---|---|---|
| `appId` | yes | Reverse-DNS id such as `com.example.app`. Must match `^[a-zA-Z]\w*(\.[a-zA-Z]\w*)+$`. It is also the OTA path prefix and the Android `applicationId` — see [the note below](#appid-is-not-the-hosts-kotlin-package). |
| `keyId` | yes | Which key in `keyring.json` signs bundles. Letters, digits, `_` and `-`. |
| `web.out` | yes | Where your web build writes its static output. |
| `web.lib` | yes | Where the generated `bridge.g.ts` and your `shim.ts` live. The wizard also looks upwards from here for the `package.json` to declare `@getvalence/bridge` in. |
| `web.routes` | no | Your routes directory, scanned for top-level routes. SvelteKit, Next.js app router, Astro and Next.js pages router layouts are understood. |
| `web.declaredRoutes` | no | Your top-level routes, listed by hand, for an app that routes in JavaScript and so has no directory to scan. Each entry starts with `/`; `/` is always included. It is combined with whatever scanning `web.routes` finds, never a replacement for it, so a routes directory added later is still checked. Without one or the other, `valence bundle` warns that the [new-route store check](/docs/guides/store-policy/#the-rules-valence-enforces) is inactive. |
| `web.entry` | no | The entry file inside `web.out`. Default `index.html`. |
| `web.connect` | no | Extra browser connection URLs added to the signed CSP `connect-src` alongside `sync.base`. This is CSP-only: it does not grant native HTTP access or send a token. Paths and third-party services remain supported. Changing it requires a new signed bundle. |
| `http.origins` | no | Exact HTTP(S) origins trusted with the user token for native `http.request`, compiled as `ValenceConfig.httpOrigins`. Empty denies every native request; `sync.base` is not implicit permission. No credentials, paths, query, fragments or wildcards. Run codegen and ship a store build when adding an origin. See [Your own backend](/docs/guides/your-backend/). |
| `http.maxBodyBytes` | no | Compiled decompressed response byte cap, integer 1..262144, default 65536. Requests remain 64 KiB; the escaped reply including headers still fits the separate 256 KiB bridge envelope. Regenerate and ship a store build. [Response size grants](/docs/guides/http-response-limits/). |
| `host.dir` | yes | The Flutter host directory. |
| `host.database` | no | The SQLite file name, if it is not `valence.db`. Only needed by an app [migrating from 0.3](/docs/getting-started/migrating-from-0-3/#keeping-your-database) whose generated host chose its own name. Pointing it at the wrong name does not fail: it creates a new empty store beside the full one. |
| `ota.base` | no | The static host that serves signed bundles. **`codegen` compiles it into `config.g.dart` and therefore into the binary, so changing it needs a store release** — pick a hostname you will control long-term and put it in front of whatever storage you actually use, the same way you would treat the app id. |
| `sync.base` | no | The sync API base URL. Its origin is added to the CSP. |
| `data` | no | Read-only buckets and their schema numbers (integers of at least 1). |
| `cache` | no | Unique names from `data` granted disposable REST overlays through revision-18 `data.cache`, compiled as `cacheBuckets`. Empty denies all cache writes. Removing a grant clears retained overlays at native open, preserving server rows. New `data.cache` declarations use `since >= max(18, shipped store schema version + 1)`; preserve shipped declarations. Cache-enabled buckets still need valid sync endpoints when sync is configured; a 404 fails the run. **Nothing bounds a granted bucket but your own pruning** — one value is capped at 64 KiB and the row count, total bytes and age are not, so write the retention rule with the first `data.cache` call; `doctor`'s `REST cache` row names the grant and the missing ceiling. [REST cache setup and lifetimes](/docs/guides/rest-cache/). |
| `writable` | no | Buckets the user can write. They always use schema 1. A bucket cannot also be in `data`. |

`http.origins` grants token trust in release builds too. Use HTTPS for remote APIs;
Android's network security XML does not reliably block native Dart cleartext HTTP.
For local RPC tests use `http://127.0.0.1:<port>` with `adb reverse`, and remove
test origins before shipping. See [native HTTP transport](/docs/guides/your-backend/#responses-and-limits).

### What `codegen` does with this file

It writes one `valenceConfig` constant into `<host.dir>/lib/valence/config.g.dart`, a `ValenceConfig`
that you pass to `Valence.open`. Everything above becomes a field on it, plus `bridgeVersion`, which is
wired to the generated `hostBridgeVersion` rather than to a second literal — a host that under-reports its
bridge version refuses its own built-in bundle at check 5 and has nothing left to serve.

`ValenceConfig` has further fields the package defaults and `valence.config.json` does not cover, because
they are code-level choices rather than project configuration: `bundleSizeCap`, `dataSizeCap`,
`readyTimeout`, `updateInterval`, `pullPageLimit`, `builtinAssetDir`, `seedAsset` and `authToken`. Use
`valenceConfig.copyWith(...)` at the `Valence.open` call if you need to change one.

`authToken` is the one worth a sentence: leave it unset and the host uses the token the page stored with
`auth.setToken`, which is what most apps want ([Login and secrets](/docs/guides/auth/)). Set it and your
callback wins on every request — the escape hatch for a token your Dart code derives rather than
receives, such as a Firebase ID token.

### `appId` is not the host's Kotlin package

`appId` must equal the Android `applicationId`, and **nothing writes `applicationId` for you.** `flutter create --org com.example --project-name example_host` produces `com.example.example_host`, which is usually not your `appId`, so set `applicationId = "<appId>"` in `android/app/build.gradle.kts` by hand. `doctor` fails while the two differ, because the forced-update screen and `app.openStore` open the Play listing for `appId`. OTA is unaffected: its paths use `appId` on both sides.

The host's Kotlin package is Flutter's `namespace`, taken from the Flutter project name, so a correctly set-up host ends up with `applicationId = com.example.app` and `namespace = com.example.example_host`. That is an ordinary Android arrangement, but plenty of Flutter plugins assume the two match and build class names as `<applicationId>.<ClassName>`.

**Prefer a fully-qualified class name whenever a plugin asks for one** — `home_widget`'s `qualifiedAndroidName`, for instance. The failure is a `ClassNotFoundException` thrown inside the plugin's own Kotlin: invisible to `dart analyze`, invisible to every unit test, and reachable only on a device.

## `valence/keyring.json`

```json
{ "k1": "<base64 raw Ed25519 public key>" }
```

Public keys only, so it is safe to commit. `keygen` adds an entry, and `codegen` compiles the keyring into `config.g.dart`. The host picks a key by the manifest's `keyId` and refuses unknown ids.

## `.valence/baseline.json`

```json
{ "storeSeq": 1760611200, "storeRoutes": ["/", "/schedule"], "storeSchema": { "version": 1, "methods": {}, "events": {}, "types": {} }, "lastSeq": 1760697600, "floor": 0 }
```

| Field | Meaning |
|---|---|
| `storeSeq` | The `seq` of the bundle last built with `bundle --store`. |
| `storeRoutes` | The top-level routes that bundle contained, scanned or declared. New routes since then raise a warning. |
| `storeSchema` | The bridge schema that bundle shipped. It becomes additive-only. |
| `lastSeq` | The highest `seq` issued. Keeps `seq` increasing across machines. |
| `floor` | The current floor. It only goes up. |

Commit this file after every release, and **treat it as append-only**. It is the only record of what the stores reviewed, the additive-only check is made against it, and `bundle --store` is the only command that writes it — so losing it is undetectable afterwards. A `--store` build whose schema is not additive against the recorded one is refused; [`--rebaseline`](/docs/reference/cli/#the-baseline-is-the-record-of-what-the-stores-reviewed) forces it through with a warning.

## `.valence/test-matrix.json`

Maps each test layer to the host-relative test files that cover your app's own wiring at that layer. The layer IDs are `bridge`, `loopback`, `updater`, `store-sync` and `integration`; each file is `test/…_test.dart` or `integration_test/…_test.dart`.

```json
{
  "bridge": ["test/handlers_test.dart"],
  "loopback": [],
  "updater": [],
  "store-sync": ["test/notes_sync_test.dart"],
  "integration": ["integration_test/app_test.dart"]
}
```

An empty array means "no app-owned wiring at this layer; the package's own suite covers it", and `doctor` reports it as a warning, not a failure. A missing `test-matrix.json`, or a layer left out of it, is also a warning. A listed test file that no longer exists fails, so remove it from the map when you delete the test. `doctor --tests` runs the mapped unit tests; `integration` rows stay a warning, because they need a device. Commit it.

## `.valence/stack-check.md`

A dated report of the stack versions and store policy that were checked, written by the docs scout during `/valence init` and `/valence doctor`. `doctor` warns when it is missing. Commit it, so the next contributor can see what was checked and when.

## `.gitattributes`

This file is mandatory. Git for Windows' `core.autocrlf` otherwise rewrites the built-in bundle's bytes, and every hash and signature breaks. Use one pattern per line, because git ignores a line with several patterns:

```
mobile/assets/valence/** -text
*.g.dart text eol=lf
*.g.ts text eol=lf
valence/*.json text eol=lf
```

Also keep generated files out of formatters such as Prettier and Biome.

## Where the keys live

| What | Where |
|---|---|
| Private signing key | `~/.valence/keys/<appId>.<keyId>.pem`, or the `VALENCE_SIGNING_KEY` CI secret. Never in the repo. |
| Public keys | `valence/keyring.json`, committed. |

On the device, update state is kept in `<appSupport>/valence/state.json`, outside the backup. See the [update protocol](/docs/reference/update-protocol/#state-file).

## Offline tooling fields (0.4)

| Field | Meaning |
|---|---|
| `ota.channel` | Compiled host channel, default `production`, letters/digits/underscore/hyphen. Codegen emits `valenceOtaChannel` and `valenceConfig.channel`. Change before a host build. |
| `seedSchemas` | Extra declared read-only seed schemas, for example `{ "plants": [1, 2] }`. Current `data` pairs are implicit. Buckets must exist in `data` and cannot be writable. |
| `nativeValue` | Distinct declarations from `offline`, `notifications`, `widget`, `share`, `haptics`, `biometric`, `links` (deep links). Doctor needs at least two and still warns that device behavior is unverified. |

[Offline tooling](/docs/guides/offline-tooling/) documents seed filenames and doctor evidence.

## Deep-link origins


`links.origins` is an optional array of exact lowercase HTTPS/custom-scheme origins, default empty. It compiles into `ValenceConfig.linkOrigins` in a store build; OTA manifests cannot extend it. This is independent of `http.origins` and CSP `web.connect`. See [deep-link configuration and platform registration](/docs/guides/deep-links/).

## Permission allowlist

`permissions: { "kinds": ["camera", "notifications"] }` compiles `ValenceConfig.permissionKinds`. Empty or absent denies every kind. Supported kinds are camera, location, notifications, contacts, bluetooth, microphone and photos. Unknown or duplicate kinds fail codegen. Changing the list requires native declarations, regeneration and a store build. See [setup](/docs/guides/permissions/).


## Local reminders

Compiled configuration: notifications.enabled defaults to false; notifications.icon is a bundled lowercase drawable name, default ic_stat_valence. Run codegen and ship a store build to change either. [Setup and API details](/docs/guides/local-notifications/).

## Store-host updates

Revision 17 adds `needsStoreUpdate`, nullable `BundleStatus.requiredBridge` and
`minHost`, and fixed-destination `app.openStore()` (since 17). A signed manifest
`minHost` can require a newer native host and is cached for offline blocking.
Older schemas keep `rejected`; older runtimes cannot be forced. iOS uses the
store-compiled numeric `store.iosAppId` and remains experimental and untested.
See [Forcing an update](/docs/guides/forcing-an-update/) for setup, signed
withdrawal, rollout limits and retained-data behavior.
