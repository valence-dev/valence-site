---
title: Migrating from 0.3
description: Move a Valence app with a generated Flutter host onto the valence and @getvalence/bridge packages, without losing data, update state or your signing key.
sidebar:
  order: 4
---

In 0.3, `/valence init` **generated** the host runtime — about 1,500 lines of Dart — into your Flutter
project, and copied a `client.ts` into your web app. Every app therefore carried its own copy of the OTA
verification, the rollback state machine and the bridge trust boundary, and a fix to any of them reached
nobody. During test week one bug in the rollback loop had to be fixed by hand in four separate apps.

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
:::

## Before you start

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

`flutter pub add valence` brings the verified stack with it: `webview_flutter`, `sqflite`,
`path_provider`, `cryptography`, `crypto`, `http`, `url_launcher` and `connectivity_plus`. Remove those
from your own `pubspec.yaml` **only if nothing else in your app uses them directly.**

`workmanager` is not one of them. The package deliberately does not depend on it — it applies the Kotlin
Gradle Plugin and warns on every Android build — so if you register background sync, keep it, and point
it at `Valence.backgroundSync(valenceConfig)`.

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

`lib/main.dart` becomes about twenty lines:

```dart
import 'package:flutter/material.dart';
import 'package:valence/valence.dart';

import 'valence/bridge.g.dart';
import 'valence/config.g.dart';

Future<void> main() async {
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
class AppHandlers extends ValenceBuiltins implements BridgeHandlers {
  AppHandlers(super.valence);

  @override
  Future<void> hapticsTap() async => HapticFeedback.lightImpact();
}
```

Delete your implementations of `app.ready`, `app.info`, `data.get`, `data.list`, `data.put`, `sync.now`,
`prefs.get`, `prefs.set`, `open.external` and `bundle.applyUpdate`. The generated `ValenceBuiltins`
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

On the web side, your imports move from `client.ts` to the generated file:

```ts
// 0.3
import { call, has, on, ready, connect, BridgeError } from '$lib/valence/client';

// 0.4
import { call, has, on, ready, connect, BridgeError } from '$lib/valence/bridge.g';
```

Import from `bridge.g.ts`, **not** from `@getvalence/bridge`. The generated file is what binds your
method table, so `call('data.get', { bucket, key })` is type-checked against *your* schema; importing the
package directly loses that. Your `shim.ts` can now be typed as the generated `AppShim`, which turns a
fallback with the wrong signature into a compile error.

## Keeping your database

The package opens `<appSupport>/valence.db`. If your 0.3 host chose a different file name, say so once in
`valence/valence.config.json`:

```json
{
  "host": { "dir": "mobile", "database": "my_app.db" }
}
```

codegen puts it into `valenceConfig.databaseName`, and the package reads your existing rows.

:::caution[Get this right before you ship]
Pointing at the wrong name does not fail loudly. It creates a new, empty store next to the full one, and
the app looks like a fresh install to the user. Check the name that is actually on a device:

```sh
adb shell run-as <your applicationId> ls files/../app_flutter
```
:::

## What does not change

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
- [What beta means](/docs/getting-started/beta/)
