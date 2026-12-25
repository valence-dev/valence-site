---
title: Migrating from 0.3
description: Move a Valence app with a generated Flutter host onto the valence and @getvalence/bridge packages, without losing data, update state or your signing key.
sidebar:
  order: 4
---

In 0.3, `/valence init` **generated** the host runtime — about 1,500 lines of Dart — into your Flutter
project, and copied a `client.ts` into your web app. Every app therefore carried its own copy of the OTA
verification, the rollback state machine and the bridge trust boundary, and a fix to any of them reached
nobody unless every app copied it again by hand.

From 0.4 the runtime is two published packages:

| | |
|---|---|
| [`valence`](https://pub.dev/packages/valence) on pub.dev | The whole Flutter host |
| [`@getvalence/bridge`](https://www.npmjs.com/package/@getvalence/bridge) on npm | The whole web client |

`valence codegen` now emits only what depends on your schema, and imports the rest.

:::note[Your data carries over]
This is not a reinstall. The SQLite file, the outbox, every bucket's `max_usn`, and `state.json`'s
`current`, `previous`, `pending`, `trial`, `trialFails`, `bad`, `floor` and `installId` are all read
exactly as your 0.3 host wrote them. A device mid-trial is not re-trialled, a bundle in `bad` stays
refused, a queued write keeps its original op id, and no bucket re-pulls from zero. The package's test
suite covers each of those.

Two things to know before you ship it, both covered below: if your 0.3 host put the database in the
application *documents* directory, the package has to move it — [the directory is
fixed](#the-directory-is-fixed-and-the-package-moves-a-03-database-into-it) — and `sync.status`'s
`lastSyncedAt` is the one piece of sync state that does **not** carry over.
:::

## Before you start

If you shipped a custom `link.initial` before schema 9, keep its handler and your
`link.opened` emitter. A `since: 2` method returning `string?` remains app-owned;
the package's nullable `{url, path}` method delegates only from `since: 9`.
Keep the shipped signature, event payload, `since` and baseline unchanged.
Do not rebaseline or renumber to migrate. Keep your routing adapter instead of
`onLink`, which expects the modern shape, and leave `links.origins` empty while
your own native listeners deliver links. See [deep links](/docs/guides/deep-links/).

- **Commit everything.** This deletes files.
- **Note your database file name.** If your 0.3 host called it anything other than `valence.db`, you
  need one config line — see [keeping your database](#keeping-your-database).
- **Keep `.valence/baseline.json`.** It is what makes the additive-only schema guard work, and a missing
  one reads as "no store build yet", which silently switches the guard off.

## 1. Update the tooling

```sh
npx create-valence@latest update
```

That replaces `valence/valence.mjs` and the `/valence` skill and its agents. Then start a **new** Claude
Code session, because a session that was already open does not pick up a skill that appeared mid-session.

## 2. Add the two packages

```sh
cd <your flutter host> && flutter pub add valence
cd <your web app>      && npm install @getvalence/bridge
```

**Installing a prerelease tarball from a fixed path? Check the lock entry, not the file.** `npm install
./vendor/getvalence-bridge.tgz` records the tarball's SHA-512 in `package-lock.json`, and replacing the
file at the same path does not change the path — so npm can satisfy the dependency from its integrity
match and keep the older contents, `--force` included. Verify the lock entry against the tarball you
actually have, and if it disagrees, `npm uninstall @getvalence/bridge` and install it again rather than
reinstalling over it. Installing by version from npm cannot hit this; a vendored prerelease at a stable
path can, and the symptom is a build whose bridge is one snapshot behind with nothing warning about it.

`flutter pub add valence` brings the verified stack with it: `webview_flutter`, `sqflite`,
`path_provider`, `cryptography`, `crypto`, `http`, `url_launcher` and `connectivity_plus`. Remove those
from your own `pubspec.yaml` **only if nothing else in your app uses them directly.**

`workmanager` is not one of them. The package deliberately does not depend on it — it applies the Kotlin
Gradle Plugin and warns on every Android build — so if you register background sync, keep it, and point
it at `Valence.backgroundSync(valenceConfig)`.

:::note[The old notification dependency conflict is historical]
The current built-in reminder stack uses `flutter_local_notifications` 23.0.4+ with
`connectivity_plus` 7.3.2 and resolves without a `dbus` override. Follow the
[current local-reminder setup](/docs/guides/local-notifications/#android-setup).

The conflict observed on 2026-10-17 involved the older 19.x notification plugin:
its Linux implementation required `dbus ^0.7.8`, while connectivity required
`dbus ^0.8.0`. Do not copy that stack's override into a current host. If your app
still pins 19.x directly, review its app-owned notification calls before upgrading.
If you added a `dbus` override solely for this old conflict, remove it and run
`flutter pub get` to check the complete dependency graph; keep any unrelated
constraints your app still needs.
:::

## 3. Delete the generated runtime

From your Flutter host:

```
lib/valence/server.dart      → ValenceServer
lib/valence/updater.dart     → ValenceUpdater
lib/valence/store.dart       → ValenceStore
lib/valence/sync.dart        → ValenceSync
lib/valence/host.dart        → ValenceApp
lib/valence/bridge.dart      → the generated ValenceBuiltins, plus your own methods (step 4)
lib/valence/manifest.dart    → if your host had one
lib/valence/state.dart       → if your host had one
```

From your web app:

```
<web lib>/client.ts          → @getvalence/bridge
```

**Keep** `lib/valence/bridge.g.dart`, `lib/valence/config.g.dart` and `<web lib>/bridge.g.ts` — codegen
rewrites them in step 5 — and **keep** `<web lib>/shim.ts`, which is your own browser fallbacks.

Your 0.3 host's Dart tests for the updater, the state machine, the store, the bridge and sync can go too.
That is the [§8 test matrix](/docs/reference/spec/), and it is now the package's own suite, run on every
release of the package rather than once in your repo. Keep any test of your *own* bridge methods.

## 4. Write the two small files

`lib/main.dart` becomes about twenty lines. Add its UI dependency to the host with `flutter pub add material_ui`:

```dart
import 'package:material_ui/material_ui.dart';
import 'package:valence/valence.dart';

import 'valence/bridge.g.dart';
import 'valence/config.g.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final valence = await Valence.open(valenceConfig, hostBuild: 1);
  final handlers = AppHandlers(valence);
  runApp(
    MaterialApp(
      home: ValenceApp(
        valence: valence,
        dispatch: (raw, nonce) => bridgeDispatch(handlers, raw, nonce: nonce),
      ),
    ),
  );
}
```

`hostBuild` is your Android `versionCode` or iOS `CFBundleVersion`. It is what `app.info` reports as
`host`.

`lib/valence/handlers.dart` keeps **only the methods your 0.3 `bridge.dart` wrote itself**:

```dart
import 'package:flutter/services.dart';
// BridgeError and BridgeErrorCode come from here, not from bridge.g.dart.
import 'package:valence/valence.dart';

import 'bridge.g.dart';

class AppHandlers extends ValenceBuiltins implements BridgeHandlers {
  AppHandlers(super.valence);

  @override
  Future<void> hapticsTap() async => HapticFeedback.lightImpact();

  @override
  Future<String> somethingThatCanFail() async {
    throw BridgeError(BridgeErrorCode.unsupported, 'not on this platform');
  }
}
```

:::note[`BridgeError` needs the package import]
0.3 generated `BridgeError` into your `bridge.g.dart`, so every file that threw one already had it. 0.4's
`bridge.g.dart` imports it from the package without re-exporting it, so those files now fail to compile
with *"The name 'BridgeError' isn't a class"*. Add `import 'package:valence/valence.dart';` to each one —
not `package:valence/codegen.dart`, which fails the same way.
:::

Delete your implementations of `app.ready`, `app.info`, `data.get`, `data.list`, `data.put`, `sync.now`,
`prefs.get`, `prefs.set`, `open.external`, `bundle.applyUpdate` and, from 0.4, `secure.*` and `auth.*`. The generated `ValenceBuiltins`
implements all of them by delegating to the runtime — and **that is where the policy for them lives**: the
writable-bucket check, the reserved `valence.` prefs keys, the `open.external` scheme allow-list and the
`data.list` clamp. Keeping your own copies is exactly how those drift.

The analyzer is your checklist. Anything still abstract on `BridgeHandlers` is a method the package does
not implement, which means it is yours.

## 5. Regenerate and check

```sh
node valence/valence.mjs codegen
cd <your flutter host> && flutter pub get && dart analyze --fatal-infos lib test && flutter test
```

`config.g.dart` changes shape. 0.3 emitted five loose constants; 0.4 emits one `valenceConfig`:

| 0.3 | 0.4 |
|---|---|
| `valenceAppId` | `valenceConfig.appId` |
| `valenceKeyring` | `valenceConfig.keyring` |
| `valenceOtaBase` | `valenceConfig.otaBase` |
| `valenceSyncBase` | `valenceConfig.syncBase` |
| `valenceWritableBuckets` | `valenceConfig.writableBuckets` |

If `codegen` refuses with *"is implemented by the valence package, so its params must stay …"*, your
schema redefined a built-in method. Those are delegated to the runtime, so a changed shape would compile
and then pass the wrong arguments — a bug only a device would find. Restore the shape it names and add
your variant under a new name; [the schema is additive only](/docs/guides/bridge/#evolve-the-schema-safely)
in any case.

Adopting a built-in that replaces a method of your own — `notify.schedule` for a hand-written
`notify.daily`, say — leaves the old name behind, because `codegen` refuses to remove a method a store
build shipped. Once nothing calls it, mark it
[`"retired": true`](/docs/guides/bridge/#retiring-a-method-you-no-longer-call): the declaration stays, so
`has()` and every bundle already in the field are unchanged, and the generated `ValenceBuiltins` answers
it with `E_UNSUPPORTED` — so the handler and the native code behind it can finally be deleted.

On the web side, your imports move from `client.ts` to the generated file:

```ts
// 0.3
import { call, has, on, ready, connect, BridgeError } from '$lib/valence/client';

// 0.4
import { call, has, on, ready, connect, BridgeError } from '#lib/valence/bridge.g';
```

Import from `bridge.g.ts`, **not** from `@getvalence/bridge`. The generated file is what binds your
method table, so `call('data.get', { bucket, key })` is type-checked against *your* schema; importing the
package directly loses that. Your `shim.ts` can now be typed as the generated `AppShim`, which turns a
fallback with the wrong signature into a compile error.

## Three things to check in your own web app

The packages fix these for you in the host. These three are in code only you can change.

1. **Does `ready()` run on every screen that can be the first one?** The rule was always "after the first
   meaningful paint", and the natural place to put it is the end of the data load. A first-run gate, an
   empty state, a permission prompt and an error screen all paint without that load finishing, and on a
   fresh install one of them can be the whole first launch — after which the host counts a failed trial
   and rolls back code that was never broken. Put the call in a `finally`, or in a mount effect every
   rendered path reaches. [More in the web-app guide](/docs/guides/web-app/#ready).
2. **Does your build register a service worker?** It will answer from Cache Storage without asking the
   host's server, which revalidates every bundle file against its hash — so a new release can render as
   the old one, and the trial will commit on that old page's `ready()`. Inside the app you do not need
   one: the bundle is already on the device. Register it only when `inHost()` is false. `valence bundle`
   warns if it sees a registration.
3. **Do you want to know whether a sync actually ran?** `SyncResult` can now carry
   `"reason": "string?"` — `"ok"`, `"busy"` or `"offline"`. Without it a run the sync lease refused to
   start is indistinguishable from "already up to date", so a freshness indicator lies. Add the field to
   your `SyncResult` type and run `codegen`; it counts as additive even against a schema a `--store`
   build recorded, so no `--rebaseline`. Keep the null check until the store build that has the field is
   the oldest one you support — your host ships in the APK, your page ships in a bundle.

If you wrote any part of your own host rather than using the package, also change bundle files from
`Cache-Control: immutable` to `no-cache` with the file's sha256 as an `ETag`. That one is not optional:
`immutable` means your updates can silently not happen and your rollback cannot tell.
[Why](/docs/guides/host/#the-local-server).

## Optional: take the 0.4 auth methods

Nothing in the migration requires this, but if your app has a login, 0.4 is the release that gives it
somewhere to keep a token. Add five methods and one event to `valence/bridge.schema.json`, bump
`version` to `2`, and run `codegen` again:

```json
"secure.get":     { "since": 2, "params": { "key": "string" }, "returns": "string?" },
"secure.set":     { "since": 2, "params": { "key": "string", "value": "string" }, "returns": "void" },
"secure.delete":  { "since": 2, "params": { "key": "string" }, "returns": "void" },
"auth.setToken":  { "since": 2, "params": { "token": "string?" }, "returns": "void" },
"auth.hasToken":  { "since": 2, "params": {}, "returns": "bool" }
```

```json
"auth.expired":   { "since": 2, "payload": {} }
```

They are built-ins, so there is no handler to write — `ValenceBuiltins` delegates them to the package.
What they do and what they deliberately do not do is [Login and secrets](/docs/guides/auth/).

If the device can be shared, take [the account switch](/docs/guides/accounts/) with them: two more
params on `auth.setToken` and one more method, at version 13 rather than 2.

**The bump has one consequence:** `requires.bridge` follows the schema version, so your next OTA release
declares `2` and the hosts already in the field stop taking it until your store build lands. If you need
one more release to reach them, pin it with `valence bundle --requires-bridge 1`.

## Keeping your database

The package opens `<applicationSupportDirectory>/valence.db`. If your 0.3 host chose a different file
name, say so once in `valence/valence.config.json`:

```json
{
  "host": { "dir": "mobile", "database": "my_app.db" }
}
```

codegen puts it into `valenceConfig.databaseName`, and the package reads your existing rows.

:::caution[Get the file name right before you ship]
Pointing at the wrong name does not fail loudly. It creates a new, empty store next to the full one, and
the app looks like a fresh install to the user. Check the name that is actually on a device — both
directories, because 0.3 allowed either (see below):

```sh
adb shell run-as <your applicationId> ls files
adb shell run-as <your applicationId> ls app_flutter
```
:::

### The directory is fixed, and the package moves a 0.3 database into it

`host.database` names the **file**. The directory is not configurable, and in 0.4 it is always the
application support directory.

That matters because 0.3's spec never named a directory — it said only that the database lives outside
`valence/` — so a 0.3 host could legitimately have used either `path_provider` directory. On Android they
are different places:

| `path_provider` call | Android path |
|---|---|
| `getApplicationSupportDirectory()` — what 0.4 uses | `/data/user/0/<applicationId>/files` |
| `getApplicationDocumentsDirectory()` | `/data/user/0/<applicationId>/app_flutter` |

**If your 0.3 host used the documents directory, the package moves the database for you** on the first
0.4 launch, before it opens anything:

- it moves the `-wal` and `-shm` sidecars with it, and the `.db` last — moving the `.db` alone would
  discard every commit still in the write-ahead log, which for a syncing app is the last sync;
- it never overwrites a database already in the support directory, so a device that has run 0.4 before is
  left alone;
- it logs one line, which is how you confirm it happened:

  ```
  I flutter : store: moved the 0.3 database to /data/user/0/dev.example.app/files
              (valence.db, valence.db-wal, valence.db-shm)
  ```

The package does this rather than your `main()` because it is the only component that knows nothing else
holds the file open yet. You do not need `legacy_db.dart`-style code of your own.

:::note[Confirm it on a device, not in a unit test]
Check the row counts your app shows before and after the upgrade on a device carrying real data. Install
over the top with `adb install -r` — never uninstall first, because the carry-over is the thing you are
testing.
:::

## What does not change

- **`lastSyncedAt` is the exception, and it reads `null` on the first launch.** `sync.status` is new in
  0.4, so no 0.3 host ever wrote its timestamp. A migrated device therefore reports `lastSyncedAt: null`
  while holding a complete, current database — and the honest rendering of `null` is "Never synced",
  under data that is anything but. It self-corrects on the first 0.4 sync, which is usually seconds after
  launch, and there is no setter to seed it. If your UI shows freshness, treat `null` as *"not known
  yet"* rather than *"never"*: say nothing instead of saying something false. `pending` and the
  last-attempt `offline` flag are correct from the first call.
- **`state.json` stays at `<appSupport>/valence/state.json`** and is read as written. 0.4 adds one field,
  `builtinRefused`; an absent field reads as null, and an older host ignores a field it does not know.
- **Your CAS files and manifests carry over.** The package re-verifies a manifest on disk before serving
  it, so nothing has to be re-downloaded.
- **`installId` carries over**, so a device stays in the same rollout cohort and keeps the same derived
  loopback port — which means the page's web storage survives too.
- **Your signing key, `keyring.json` and `.valence/baseline.json`** are untouched. `seq` and `floor` keep
  rising. This is not a key rotation.
- **The bundle format, the manifest, the wire protocol and the sync protocol** are unchanged. An OTA
  bundle built by 0.3 is served by a 0.4 host, and the reverse.

## The release that ships it

Swapping the host runtime is a **store release**: `lib/` changed, so the binary changed. Nothing about it
reaches existing devices over the air.

1. `node valence/valence.mjs bundle --builtin`, then `verify`.
2. `node valence/valence.mjs bundle --store`, which records the reviewed routes and schema.
3. Build, submit, and only then stage OTA releases on top. See [Releasing](/docs/guides/releasing/).

Run `/valence doctor` first. It compares the built-in manifest's `requires.bridge` against the generated
`hostBridgeVersion`, which is the one mismatch that leaves a fresh install with
[nothing to serve](/docs/reference/update-protocol/#state-machine).

## Next

- [The host guide](/docs/guides/host/), for what your app still owns
- [The bridge guide](/docs/guides/bridge/), for the built-in methods and how to add your own
- [What pre-1.0 means](/docs/getting-started/beta/)

## Existing APIs in 0.4

[Your own backend](/docs/guides/your-backend/) documents `http.request` (since 4; version 3 provides batch reads and sync status), its generated `HttpResponse {status, headers, body}`, and the reference REST sync adapter. Regenerate and ship a store build for the new method and compiled `http.origins` origins; guard calls on older hosts with `has()`. The host attaches the stored auth token, returns redirects without following them, caps request bodies at 64 KiB, decompressed response bodies at compiled http.maxBodyBytes (default 65536, range 1..262144), and headers at 16 KiB, and applies a 20-second deadline. An authenticated 401 also emits `auth.expired` once per request (`E_TIMEOUT` for the deadline, `E_OFFLINE` when the OS reports no network interface, `E_INTERNAL` otherwise; size refusals name the size and the limit; `http.cookieJar` optionally gives one compiled origin a host-held cookie jar, so a cookie-paired CSRF token can be completed without the page ever seeing a cookie, and without it a session-cookie API is out of scope). Native HTTP is online RPC; offline records still need SQLite and the sync protocol. Android is tested; iOS is experimental and untested.

The database-version-2 upgrade preserves existing queued operations and gives them a durable insertion ordinal. Pull progress is separate from completed pairs, and updater step 7 retains the sync lease until pending publication finishes. See [complete pulls and ordered writes](/docs/guides/data-and-sync/#complete-pulls-and-ordered-writes).

For the new host layout, add inset-variable content padding and keep text flexible: [Safe areas and accessibility](/docs/guides/accessibility/). Android applies native text zoom; avoid multiplying it again. Optional AppInfo.fontScale preserves old schemas.

## Optional deep links

Schema 9 adds `link.initial` and `link.opened`. Regenerate, compile `links.origins` and register matching native filters in a store build. Existing schemas keep working; `onLink()` is inert on older hosts. Follow [deep-link setup](/docs/guides/deep-links/).


## Local reminders

When adopting this runtime, enable Android core library desugaring; `valence codegen` writes both Gradle lines. For built-in local notifications, add native receivers and a status drawable, opt in with notifications.enabled, regenerate and ship a store build. Reserve distinct IDs when retaining app-owned notifications. [Setup and API details](/docs/guides/local-notifications/).

## Remote push

Remote push is opt-in in schema 12: `push.token`, passive/explicit `push.permission`, consuming `push.initial`, `push.received`, `push.tapped` and `push.tokenChanged`. Install the optional `valence_push` package and pass `createFirebasePush()` after Firebase initialization; core-only hosts do not include Firebase. Exact data-only sync hints use the existing native sync without touching OTA state. Android notification images use FCM background display; foreground messages reach the page. **Remote push (FCM) was built and run on Android, end to end. That covers foreground, background, killed-process sync, notification taps and image notifications. Token rotation has not been observed yet. iOS is experimental and untested.** See [Remote push](/docs/guides/remote-push/) for the required native setup, top-level background callback, images and test checklist.

Hosts installing `valence_push` require iOS 15.0 or later for Firebase. Core-only hosts no longer inherit Firebase. Upgrade Runner/extension target settings for push hosts; iOS is experimental and untested.

Schema 15 adds nullable builtins, persisted sync reason and signed pending urgency. [Capability revisions and durable status](/docs/guides/capabilities-and-status/) explains the schema opt-in, older-host fallbacks and scope limits.

Custom notification events: preserve the shipped payload and since values. Regenerate config, pass a native `notificationEventAdapter` to `Valence.open` for warm taps, and reuse the conversion for consume-once cold responses. Do not reinitialize the shared plugin. See [the legacy event recipe](/docs/guides/local-notifications/#keeping-a-shipped-custom-tap-event).
