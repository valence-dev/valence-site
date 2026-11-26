---
title: Quick start
description: Set up Valence in an existing web and Flutter project with one command, add the two runtime packages, and ship your first signed bundle.
sidebar:
  order: 1
---

This page takes a project with a web app and (optionally) a Flutter app to a working Valence setup.

:::caution[Android today, iOS experimental]
Everything in Valence has been built and run on **Android**. The **iOS** paths are specified and implemented but **nobody has run them yet**. Keep them; just don't plan around them being proven. If you ship to iOS first, you are the first, and the host tests and [§8 test matrix](/docs/reference/spec/) are what you have.
:::


**The wizard takes a few minutes.** Getting to a running app then means adding two packages and writing about twenty lines of `main.dart` — see [set up the host](#set-up-the-host).

## Requirements

- **Node.js 22.13 or later.** The CLI is plain Node with no dependencies. It uses `node:crypto`, `node:sqlite` and `node:util`.
- **A web app that builds to static files.** SvelteKit, a Next.js static export, Astro and Vite are detected automatically. Any single-page app that outputs static files works. The app serves one entry page for every URL, so route on the client: a multi-page site, such as Astro's default of one HTML file per page, shows its home page for every link.
- **Flutter 3.47 or later**, for the host (Dart 3.13 or later). If you do not have a Flutter project yet, the wizard uses `mobile/`.
- **Claude Code is optional.** The host runtime is the [`valence`](https://pub.dev/packages/valence) package and the web client is [`@getvalence/bridge`](https://www.npmjs.com/package/@getvalence/bridge), so there is no large implementation job either way. `/valence init` adds them, writes the setup and wires your own native methods; doing that by hand is a short afternoon.

## Run the wizard

From your project root: the directory that contains your web app. The wizard writes `valence/` into this directory, next to the web app, and uses `mobile/` here for the Flutter host if you have none yet. It looks for web apps in this directory and up to two levels below it.

```sh
npm create valence@latest
```

The app id, the OTA URL and the sync URL are compiled into the host and into every signed bundle, and the wizard says so before it asks. Changing one later means a host rebuild and new bundles. For values that work against a local server on an Android device or emulator, read [Pick the ports first](/docs/guides/local-testing/#pick-the-ports-first) before you answer.

The wizard sets up everything that does not need AI, in a few seconds:

1. **Detects** your web app, its package manager, an existing Flutter project and your app id. It only asks for what it cannot detect.
2. **Writes** `valence/valence.config.json` and the bridge schema, and declares `@getvalence/bridge` in your web app's `package.json`. It also adds `.gitattributes` and `.gitignore` entries.
3. **Generates** an Ed25519 signing key **outside the repo**, and the typed bridge code for Dart and TypeScript.
4. **Installs** the `/valence` Claude Code skill and its agents into `.claude/`, or into `~/.claude/` with `--global`.
5. **Offers to launch** `claude "/valence init"`, which adds the `valence` package, writes the host setup, wires your web app, runs the tests and has a separate reviewer agent check the result.

It is safe to run again. It never overwrites your config, your schema or files you have edited. Pass `--yes` to accept the detected defaults without prompts, for example in CI.

Two things it deliberately leaves to you:

- **Your buckets.** It writes `"data": {}` and `"writable": []`, because it cannot guess them. Name them in `valence/valence.config.json` and re-run `codegen` before `seed`: `seed` validates against `data`, `bundle` writes `requires.data` from it, and `codegen` compiles `writable` into the host, so nothing can store anything until they are declared. See [configuration](/docs/reference/config/).
- **`shim.ts`.** Only `bridge.g.ts` is generated. The shim is the browser-fallback half, and it is yours: see [the web app guide](/docs/guides/web-app/#use-the-same-build-as-a-website).

### Wizard options

| Option | Meaning |
|---|---|
| `-y`, `--yes` | Accept the detected defaults, no prompts. |
| `--web <dir>` | Which web app to use. Required when there are several and no prompt. |
| `--host <dir>` | Flutter host directory. Default: the existing Flutter app, otherwise `mobile`. |
| `--app-id <id>` | For example `com.company.app`. |
| `--ota <url>` | The static host for signed bundles. |
| `--sync <url>` | The sync API base URL. |
| `--global` | Install the skill and agents into `~/.claude` instead of `./.claude`. |
| `--force` | Replace locally edited skill, agent and `valence.mjs` files. |
| `--no-launch` | Do not offer to start Claude Code. |
| `--root <dir>` | The project root: the directory that contains your web app (or holds it up to two levels down). `valence/` and the host are written here. Default: the current directory. |

## Set up the host

The host runtime is a package. Two commands bring in everything the spec calls the host:

```sh
cd <your flutter app> && flutter pub add valence
cd <your web app>     && npm install @getvalence/bridge
```

`valence` is the loopback server with its per-launch nonce, the signature and manifest verification in
its canonical order, the activation state machine with automatic rollback, the SQLite store and its seed
import, incremental sync with its lease, the strict bridge decoding and the WebView with its navigation
lock and Android back gesture. `@getvalence/bridge` is the web half of the bridge. Both have their own
test suites, and a fix to either reaches you with `flutter pub upgrade` or `npm update` — **you never
copy, vendor or patch them.**

What is left for your app is small:

```dart
// lib/main.dart
import 'package:flutter/material.dart';
import 'package:valence/valence.dart';

import 'valence/bridge.g.dart';
import 'valence/config.g.dart';
import 'valence/handlers.dart';

Future<void> main() async {
  final valence = await Valence.open(valenceConfig, hostBuild: 1);
  final handlers = AppHandlers(valence);
  runApp(MaterialApp(
    home: ValenceApp(
      valence: valence,
      dispatch: (raw, nonce) => bridgeDispatch(handlers, raw, nonce: nonce),
    ),
  ));
}
```

```dart
// lib/valence/handlers.dart — only what is genuinely native to your app
import 'bridge.g.dart';

class AppHandlers extends ValenceBuiltins implements BridgeHandlers {
  AppHandlers(super.valence);
}
```

`valenceConfig`, `bridgeDispatch`, `BridgeHandlers` and `ValenceBuiltins` all come from `valence codegen`.
`ValenceBuiltins` already implements `app.*`, `data.*`, `prefs.*`, `sync.*`, `secure.*`, `auth.*`, `open.external` and
`bundle.*` by delegating to the package, so the analyzer names exactly what is still yours.

Three things a package cannot write, which the [host guide](/docs/guides/host/) spells out: the asset
declarations in `pubspec.yaml`, the Android and iOS platform files, and your
[native-value capabilities](/docs/guides/store-policy/).

### Before your first Android build

- **Set `applicationId` after `flutter create <host dir>`.** Set `applicationId = "<appId>"` in `android/app/build.gradle.kts` to the `appId` in `valence/valence.config.json`, then run `node valence/valence.mjs codegen` again. Nothing sets `applicationId` for you; the `doctor` row `store listing` fails until they match, because the forced-update screen and `app.openStore` open the Play listing for `appId`.
- **Run `codegen` again once the host exists.** If `flutter create` made `android/` after the wizard ran, run `node valence/valence.mjs codegen` again: it adds core library desugaring, updates the template `compileSdk` and adds `INTERNET` to the main manifest if missing. See [platform setup](/docs/guides/host/#platform-setup).
- **Declare `INTERNET` in the main manifest.** `android/app/src/main/AndroidManifest.xml` needs this line inside `<manifest>`, outside `<application>`; `codegen` adds it:

  ```xml
  <uses-permission android:name="android.permission.INTERNET"/>
  ```

  The host serves your web app from a local (loopback) server, and Android refuses any socket without this permission. `flutter create` adds it only to the debug and profile manifests, so debug works but release shows a start-up error: "the OS refused a loopback socket … declare INTERNET". The `doctor` row `Android internet` fails if it is missing from the main manifest.
- **Set the app name.** Android uses the host folder name as the app label by default; set `android:label="Your app name"` on `<application>` in the main manifest so permission dialogs use your app name.
- **Use the Android build floor.** The runtime needs `compileSdk` 37, Android Gradle plugin (AGP) 9.1.1 or later and Gradle 9.3.1 or later. `codegen` rewrites the template line `compileSdk = flutter.compileSdkVersion` to `compileSdk = 37`. It never edits AGP or the Gradle wrapper, and `doctor` has an `Android build` row that fails with the exact values it found. A host made by an older `flutter create` (AGP 8) also needs `android.newDsl=false` and `android.builtInKotlin=false` in `android/gradle.properties`. See [Migrating to 0.5](/docs/getting-started/migrating-to-0-5/).
- **Declare the bundle assets.** List both `assets/valence/builtin/` and `assets/valence/builtin/files/` under `flutter: assets:` in the host's `pubspec.yaml` (asset directories are not recursive), plus `assets/valence/seed.db` if you seed data. Without them the build succeeds and the app starts with "no bundle to serve". `doctor` checks this.
- **Pad for the system bars.** The WebView draws edge to edge, so your first screen sits under the status bar until you pad with `--valence-inset-top` and its siblings. See [Safe areas and accessibility](/docs/guides/accessibility/).

### Your app's UI library

Valence does not ask you to use any UI library. Its own screens (loading, error and update required) are drawn with plain Flutter widgets, so there is no Material dependency. They work under a legacy `MaterialApp`, a `material_ui` app or a Cupertino app, and they follow the phone's dark mode. If the Play Store cannot be opened, the update-required screen says so inline. Moving your own app off `package:flutter/material.dart` is optional and separate from Valence.

### With Claude Code

Run this **in a new session**:

```sh
claude "/valence init"
```

The skill is installed into `.claude/` during the wizard's run, and a Claude Code session that was already open does not pick up a skill that appeared mid-session — `/valence` will come back as an unknown skill until you start a fresh one. The command above starts one.

`/valence init` uses three kinds of agents: a docs scout that checks the current Flutter and store documentation, two builders working in parallel on the Flutter host and the web side, and a separate reviewer agent that checks the result. It finishes by writing an `AGENTS.md` section so every later contributor follows the same rules. It needs an interactive session with subagents available; if yours cannot spawn agents, `SKILL.md` has a single-agent order to follow instead.

The builders do **not** write the runtime. Their job is the wiring above, your own bridge methods, the
platform files and the tests that cover them.

### Migrating from 0.3

If your app already has a *generated* host — the 1,500 lines of `server.dart`, `updater.dart`,
`store.dart`, `sync.dart`, `bridge.dart` and `host.dart` that 0.3 wrote into your repo — follow
[Migrating from 0.3](/docs/getting-started/migrating-from-0-3/) instead. Your data, your update state and
your signing key carry over untouched.

If your host is on 0.4, follow [Migrating to 0.5](/docs/getting-started/migrating-to-0-5/).

## Ship the first release

1. Build your web app so its output exists at the path in `web.out`.
2. Build the built-in bundle that ships inside the app, for the store submission:

   ```sh
   node valence/valence.mjs bundle --store
   ```

3. Build and submit the Flutter app.
4. After that, every UI change is an over-the-air release. See [Releasing](/docs/guides/releasing/).

## Other commands

```sh
npx create-valence@latest update    # update the vendored CLI, skill and agents
npx create-valence doctor           # quick health check
npx create-valence codegen --check  # any CLI command: keygen | codegen | bundle | verify | pointer | seed | version
```

For the full audit, run `claude "/valence doctor"`. See the [CLI reference](/docs/reference/cli/).

## Next steps

- Read [How Valence works](/docs/getting-started/concepts/) to see which kind of change travels how.
- Exercise the update and sync paths on your own machine first: [testing OTA and sync locally](/docs/guides/local-testing/).
- Wire your web code to native features with the [web app guide](/docs/guides/web-app/).
