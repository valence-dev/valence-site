---
title: CLI reference
description: Every command and flag of the valence CLI (keygen, codegen, bundle, verify, pointer, seed) and the create-valence wizard, with example output.
sidebar:
  order: 1
---

`codegen` and `bundle` resolve config `plugins` before validating the schema.
`codegen --check` detects fragment edits as stale output; a shipped definition
cannot be removed or changed through a fragment. See the
[plugin guide](/docs/guides/plugins/) for packaging and registration.

Doctor's `native plugin registration` row lists required namespaces and methods as
a warning. Regenerated `ValenceBuiltins` checks registrations at construction in
every build mode; test construction of your real app handlers before shipping.
Doctor cannot execute native registration or verify platform setup.

Valence has two command-line entry points. The **wizard** (`create-valence`) sets up a project and passes any other command through to the **CLI** (`valence.mjs`), which the wizard also copies into your repo so CI needs no install. Both need Node.js 22.13 or later, and the CLI has no dependencies.

```sh
node valence/valence.mjs <command> [options]     # the vendored CLI
npx create-valence@latest <command> [options]    # the wizard, which also forwards CLI commands
```

Except for `dev`, which streams server logs and prints a Flutter command, CLI commands read `valence/valence.config.json` and print their result as JSON on success. On failure they print `valence: <message>` to stderr and exit with status 1. Add `--root <dir>` to run against another project root (default `.`). `--help` or `-h` prints the usage text.

## `dev`

`node valence/valence.mjs dev --web-dir web --port 5173 --device-host 10.0.2.2`

Runs the selected package's dev script with Vite-compatible host/port/strictPort arguments.
Prints `flutter run --debug --dart-define=VALENCE_DEV_URL=http://10.0.2.2:5173` for the host directory.
Defaults to a loopback-bound server (`--host 127.0.0.1`). A physical-device LAN
address or hostname requires `--allow-lan`; that mode binds `0.0.0.0` and warns
that cleartext LAN code gains the full bridge, secure storage, SQLite and auth
changes. Only exact `10.0.2.2`, `127.0.0.1` and case-insensitive `localhost` avoid
the flag. `--allow-lan` applies only to `dev`. Stop the command to stop the child process.
The chosen server receives the native bridge trust grant in debug only. Release/profile builds
ignore the define. No signing, baseline or codegen writes occur. [Guide](/docs/guides/development/).

## `version`

Prints the CLI version, as exactly one line, so a script can compare it.

`version --build` appends a digest of the CLI file itself:
`0.5.0-beta.0+build.54954a1846cf`. The version names a *release*, so two copies that generate
different code can report the same string — your vendored `valence/valence.mjs` against a newer
published one, or two pre-release snapshots. The digest changes whenever the generator does. Use it
when a built-in looks like it "has not shipped yet": if the build moved, run
`npx create-valence update` before anything else, because a CLI that has never heard of a built-in
silently generates it as *your* method. `doctor` prints the same pair in its `CLI build` row.

**It digests the CLI and nothing else, so an unchanged digest does not mean unchanged docs.** A
snapshot is six files. `references/contracts.md` and `SKILL.md` can be rewritten while
`valence.mjs` is byte-identical — which has happened, on a day the spec changed what the host does
on every cold start. Do not use the digest to decide whether to re-read the spec. Use `update`: it
now **names every file it refreshed**, and marks `contracts.md` and `SKILL.md` as the normative
ones.

```
✓ claude skill     .claude: 0 added, 2 updated, 0 replaced, 0 removed
✓ updated          .claude/skills/valence/SKILL.md — this is the spec; read what changed
✓ updated          .claude/skills/valence/references/contracts.md — this is the spec; read what changed
```

**`update` cannot install the npm half of the snapshot, and it tells you when that matters.** It
refreshes the vendored generator and re-runs codegen, but `@getvalence/bridge` is *declared* in your
`package.json`, never installed — so a clean `update` can leave you with a `bridge.g.ts` importing a
type the installed build has never exported, and the first `tsc` then blames the generated file rather
than the stale dependency. When that happens, `update` prints a `web bridge` warning naming the missing
names and the install command to run. It compares exported *names*, not versions, because the mismatch
that actually happens is a rebuilt package at an unchanged version number — a stale lockfile against a
caret range, or a pinned pre-release snapshot — which no version check can see. A changed field on a
type whose name did not change still reaches `tsc`, so run your typecheck after every `update`.

## `keygen`

Creates a new Ed25519 key in `~/.valence/keys/<appId>.<keyId>.pem` (mode `0600`) and adds the public half to `valence/keyring.json`.

```json
{ "file": "/home/you/.valence/keys/com.example.app.k1.pem", "publicKey": "<base64 raw key>" }
```

It refuses to write inside a git work tree, to reuse a `keyId` already in the keyring, or to overwrite an existing key file. To rotate, set a new `keyId` in the config and run it again.

## `codegen [--check]`

Reads `valence/bridge.schema.json`, `valence.config.json` and `keyring.json`, and writes `bridge.g.ts`, `bridge.g.dart` and `config.g.dart`. It only rewrites files whose content changed.

It also writes Android core library desugaring into `<host.dir>/android/app/build.gradle.kts` (or `build.gradle`): `isCoreLibraryDesugaringEnabled = true` in `compileOptions` and `coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.4")` in `dependencies`. Every host needs them, because `valence` depends on `flutter_local_notifications`. If `android/` does not exist yet, run `codegen` again after `flutter create`. It also rewrites the template line `compileSdk = flutter.compileSdkVersion` to `compileSdk = 37`, the floor `flutter_local_notifications` 23 needs; any other value is left alone. `codegen` warns if AGP is below 9.1.1 or Gradle below 9.3.1, and never edits either. A Gradle file with no `compileOptions` block is left alone with a warning naming the two lines. `--check` does not edit the Gradle file.

| Flag | Meaning |
|---|---|
| `--check` | Write nothing. Exit non-zero and list the stale files if any generated file differs. Run it in CI. |

It also adds `<uses-permission android:name="android.permission.INTERNET"/>` to `<host.dir>/android/app/src/main/AndroidManifest.xml` if missing. Android requires it for the local (loopback) server that serves the web app, including in release builds.

It also enforces the additive-only rules against the schema recorded by the last `bundle --store`. See the [bridge guide](/docs/guides/bridge/#evolve-the-schema-safely).

## `bundle`

Signs the web build.

```sh
node valence/valence.mjs bundle [--builtin | --store [--rebaseline]] [--floor N] [--requires-bridge N] [--urgent] [--key file]
```

| Flag | Meaning |
|---|---|
| *(none)* | Write a signed OTA bundle to `.valence/dist-ota/<appId>/`, ready to upload. |
| `--builtin` | Write the built-in bundle into the host's `assets/valence/builtin/` instead. |
| `--store` | Like `--builtin`, for a build you submit to the stores. Also records the reviewed routes and bridge schema in `.valence/baseline.json`, and prints what it recorded. |
| `--rebaseline` | With `--store`: record a schema the additive-only check would otherwise refuse. Warns. See [the baseline is the record](#the-baseline-is-the-record-of-what-the-stores-reviewed). |
| `--floor N` | Set the manifest's floor. Must not be below the current floor. |
| `--requires-bridge N` | The minimum host bridge version. On an OTA build it defaults to the bridge version of the last `--store` build, or to the schema `version` before any store build; `--builtin` and `--store` builds default to the schema `version` — see below. Refused above the `hostBridgeVersion` in the generated `bridge.g.dart` on a `--builtin` or `--store` build, because the host would then refuse its own built-in bundle. A schema bumped without a `codegen` run is caught here too. |
| `--urgent` | Set `urgent: true` in the manifest. |
| `--key <file>` | Sign with this private key file instead of the default path. Cannot be combined with `VALENCE_SIGNING_KEY`. |

Output:

```json
{ "seq": 1760611200, "files": 41, "manifest": ".valence/dist-ota/com.example.app/manifests/1760611200.json" }
```

A `--store` build adds `"recorded": { "bridge": 3, "routes": [...], "added": ["+ method widget.push"] }`, which is the diff it just wrote into the baseline.

`seq` is `max(clock seconds, baseline.lastSeq + 1, baseline.storeSeq + 1, highest local manifest + 1)`, so it stays increasing even with a slow clock or two builds in one second. Warnings go to stderr as `warning: ...`: a new top-level route, an inactive route check, a `.wasm` file, a relative asset URL in the entry page, `requires.bridge` rising above the shipped store build, a channel left pointing below a store build, and `--rebaseline`.

### The baseline is the record of what the stores reviewed

`.valence/baseline.json` is the only thing standing between you and a schema change that breaks every installed app, because the additive-only check is made **against it**. Commit it after every release and treat it as append-only.

`--store` is also the only command that *writes* it, which used to mean the guard was one command away from gone: `codegen` would refuse a method added at an already-shipped `since`, and re-running `bundle --store` would rewrite the record that refusal was made against, with nothing left afterwards to show it had ever been refused.

So `--store` now runs the same three rules against the recorded baseline before replacing it:

```
valence: methods "widget.pin" is new since the store build, so it needs since > 3
         (and version bumped to at least that)
```

`--rebaseline` is the deliberate way through, and it warns. It is only correct when nothing from the old baseline is installed anywhere — a build you never submitted, for instance. Passing it anywhere other than `bundle --store` is an error, so a release script that loses `--store` cannot drop it silently.

**A `--store` build that raises the bridge version also tells you what to pin OTA releases to.** Recording the new baseline is exactly what silences the [`requires.bridge` warning](#requiresbridge-is-a-one-way-door) for the phones still on the build before it, so the number is printed while it is still known:

```
warning: this store build takes the bridge from 2 to 3. Until it is live for users,
every OTA release has to be built with --requires-bridge 2.
```

A missing `baseline.json` reads as "no store build yet" and silently disables the guard, so restore it from git rather than rebuilding it.

### Cut the OTA release *after* the store build

A store build gets a higher `seq` than the OTA release staged on top of the previous one, and [a newer built-in bundle wins](/docs/reference/update-protocol/). So every `bundle --store` leaves your channel pointing at a release no device will ever install again:

```
warning: channel "production" points at 1792203270, below this store build's seq 1792227189.
A newer built-in bundle wins, so no device will take that release again: cut the OTA
release after the store build, not before it.
```

Treat "store build" and "release again" as one step. Watch for it in your tests too: an update-path test written as `expect(seq, isNotNull)` goes quietly green while testing nothing.

### `requires.bridge` is a one-way door

OTA builds default to `baseline.storeSchema.version`. Built-in/store builds use the current schema version. Before a store baseline exists, OTA also uses the current version. The default keeps guarded web releases reachable by hosts on the newest recorded store build.

So on an OTA build, pass the bridge version of the oldest store build you still support:

```sh
node valence/valence.mjs bundle --requires-bridge 2
```

`bundle` warns whenever the value lands above the version recorded by your last `--store` build, and tells you which number to pass. It stays quiet when a store build raises the floor itself.

**It also warns when you pin it *below* the schema version,** listing the methods **and the events** that then need a `has()` guard, with what each one does on the older host:

```
warning: requires.bridge is pinned to 20, below the schema version 21, so 1 method and
1 event need a newer host than this bundle asks for: bundle.check (throws E_UNSUPPORTED),
bundle.checked (never emitted). Gate every one of them on has(): an ungated call throws
E_UNSUPPORTED on an older host, and an ungated subscription waits for an event that never
arrives, which is the failure you are least likely to notice.
```

(Those numbers are a real release: an app whose last store build recorded schema 20 declares a built-in reserved at revision 19 as `since: 21`, because the rule is `max(reserved, baseline + 1)`.) That is the other half of the trap: a bundle pinned to 1 which calls a `since: 2` method *unguarded* passes check 5 on every bridge-1 host, loads fine, and throws `E_UNSUPPORTED` on every call — a feature dead in the field with no build-time and no store signal. **An event fails more quietly than that**, which is why it is named here too: the older host emits nothing, the subscription never fires, and there is no error anywhere to find.

**The baseline records only your newest store build.** If an older one is still in the field, that is the number to pin to, and only you know it — so silence from this warning does not mean nothing is stranded.

## `verify`

Checks a manifest, its signature and every file.

```sh
node valence/valence.mjs verify --manifest <manifest.json> --files <files dir>
```

```json
{ "ok": true, "seq": 1760611200, "files": 41 }
```

Both flags are required. It checks the signature, the `appId`, the `seq` and floor, that the entry is in the file list, that every path is safe, and every file's hash and size.

**`--files` is the content-addressed `files/` directory, not the bundle directory.** For the built-in bundle that is `mobile/assets/valence/builtin/files`, and for an OTA bundle `.valence/dist-ota/<appId>/files`. Point it one level too high and nothing resolves; `verify` says the directory is wrong and names the `files/` directory if it can see one, rather than naming the first file as missing — which is what a corrupted bundle looks like, the one thing you reach for `verify` to tell apart.

## `doctor`

Run mechanical diagnostics without an AI session:

```sh
node valence/valence.mjs doctor
node valence/valence.mjs doctor --tests
node valence/valence.mjs doctor --tests --timeout 600
npx create-valence@latest doctor --tests
```

Checks start with `CLI build` — the version and the digest of the CLI that is about to generate your code (see [`version`](#version)) — and then cover generated freshness, the `Android build` row (`compileSdk` 37, AGP 9.1.1 and Gradle 9.3.1 or later; it fails with the exact values it found and warns when it cannot read one), built-in compatibility, current seed coverage, baseline and stack report, native-value declarations, resolved Flutter dependencies and §8 mappings. The `oldest servable bundle` row passes with the lowest `requires.bridge` across the built-in bundle and every local release, which is the number a [method retirement](/docs/guides/bridge/#retiring-a-method-you-no-longer-call) turns on; it warns instead when the baseline records a release whose manifest is not in this checkout, or when a servable bundle at or above the published floor still references a retired method — references entirely below the floor pass, with the residue (an install that never committed that floor) stated, which is what makes the warning clearable by the one supported action. The `store listing` row compares `appId` with the Android `applicationId` and **fails** when they differ, because a [forced update](/docs/guides/forcing-an-update/)'s only button and `app.openStore` are built from the first and the Play listing is keyed on the second. Nothing writes `applicationId`; set it by hand (see [config](/docs/reference/config/#appid-is-not-the-hosts-kotlin-package)). The `Android desugaring` row fails until the host's Gradle file has both desugaring lines, which `codegen` writes. The `Android internet` row fails if `android/app/src/main/AndroidManifest.xml` does not declare `INTERNET`; `codegen` adds it when missing. The `bundle assets` row checks that the host's `pubspec.yaml` declares `assets/valence/builtin/`, `assets/valence/builtin/files/` and, when there is a seed, `assets/valence/seed.db`; it fails once a built-in bundle exists, because the build succeeds without them and the app starts with "no bundle to serve". The wizard adds its installation/key/attributes checks. Any FAIL exits nonzero. Missing or unexecuted evidence is WARN. See [Offline tooling](/docs/guides/offline-tooling/#mechanical-doctor) for the test matrix format and limits.

Doctor narrates itself while it runs. Each check prints `running <name>` before it starts and `<status> <name> (<ms> ms) <detail>` when it finishes — on **stderr**, so stdout stays exactly one JSON document you can pipe into `jq`, and every row in that document carries its own elapsed milliseconds. Keep the stderr stream if you wrap doctor in CI: if your wrapper kills it on a timeout of its own, the last `running …` line with no result after it is the check that was still going, which is the only thing that tells you where the time went.

`--tests` is as slow as your mapped suites. Each child command doctor spawns — a `flutter test` per mapped layer, `flutter pub deps --json`, and the whole-checkout Git private-key scan — is bounded at 180 seconds by default, so budget the sum, not one bound. A command killed by that bound is reported as a timeout that names the bound and says **no assertion ran**, and tells you to run the command yourself; it never reads as a failing test, and a private-key scan that did not finish never reads as "no key found". Those rows are still FAIL and still exit nonzero, because doctor could not establish what the row claims. Doctor runs one child command at a time; a second Flutter command running concurrently in the same checkout is the usual reason a bound is reached at all.

**`--timeout <seconds>` moves that bound** when 180 seconds is the wrong number for your checkout rather than a real problem with your app — the private-key scan grows with the repository, so a large, long-lived monorepo can hit it on a healthy app. It applies to every child command, not to the run as a whole, and the timeout row then names the bound you set. Both entry points take it. It is an integer from 1 to 3600, and anything else is refused before a single check runs. The stream's first line is `child budget <n>s`, so a capture you read later can explain its own timeout rows: `0` is "no timeout" to Node, which is exactly the unattributable hang the bound exists to prevent, and the one-hour ceiling catches a budget typed in milliseconds that would otherwise leave a CI job hanging for weeks.

**A row that reports a child command failing says what the child said.** `flutter test failed for
bridge` on its own is a failure with no explanation, and running the tests by hand afterwards and
watching them pass leaves you with two facts and nothing to reconcile them with. The row carries the
exit status (`none` when a signal killed it) and the last 8 non-empty lines of the child's output,
clipped at 200 characters each and joined with ` | ` so the row stays one line:

```
FAIL §8 bridge (3052 ms) flutter test failed for bridge (exit 1), which said: Expected: <2> | Actual: <3> | 00:02 +11 -1: Some tests failed. | Fix: correct the mapped test path or failing test, then rerun valence doctor --tests
```

Nothing is written to disk — for the whole output, run the command yourself.

## `pointer`

Writes the channel pointer.

```sh
node valence/valence.mjs pointer [--channel production] [--seq N] --rollout 0..100
```

| Flag | Meaning |
|---|---|
| `--channel <name>` | The channel name, letters, digits, `_` and `-`. Default `production`. |
| `--seq N` | Which manifest to point at. Default: the highest in `dist-ota`. |
| `--rollout 0..100` | **Required.** The percentage of phones that may take the update. |

```json
{ "file": ".valence/dist-ota/com.example.app/channels/production.json", "seq": 1760611200, "rollout": 10 }
```

## `seed`

Builds the SQLite seed from JSON files.

```sh
node valence/valence.mjs seed --from <dir>
```

Each `<bucket>.json` or `<bucket>.v<N>.json` in the directory holds `{ "schema": n, "rows": [{ "k", "v", "u", "d" }] }`. The output is the host's `assets/valence/seed.db`. See [Data and sync](/docs/guides/data-and-sync/#seed-the-first-launch).

```json
{ "out": "mobile/assets/valence/seed.db", "counts": { "schedule": 120 } }
```

Additional schemas must be declared under `seedSchemas`; current `data` schemas are implicit. Versioned filenames must match the payload. Duplicate pairs fail atomically. Multiple schemas coexist; missing current pairs warn.

## The wizard: `create-valence`

| Command | Meaning |
|---|---|
| `npx create-valence@latest [init]` | Detect the project, write config, keys and generated code, declare `@getvalence/bridge` in the web app, install the Claude skill, and offer to launch Claude Code. |
| `npx create-valence@latest update` | Update the vendored CLI, skill and agents to this version, and re-run codegen. Edits you made are kept, with backups. Warns when the installed `@getvalence/bridge` does not export what the regenerated code imports. |
| `npx create-valence@latest doctor` | Shared mechanical diagnostics plus installation checks; every failure includes a fix and exits nonzero. Device and policy evidence still needs review. See [doctor checks](/docs/guides/offline-tooling/#mechanical-doctor). |
| `npx create-valence@latest <command>` | Any CLI command above. |

Options for `init` are listed in the [quick start](/docs/getting-started/quick-start/#wizard-options).

## Environment

| Variable | Meaning |
|---|---|
| `VALENCE_SIGNING_KEY` | PEM contents of the private signing key, for CI. Use instead of a key file. |

## Claude Code commands

| Command | Meaning |
|---|---|
| `/valence init` | Detect your web app, scaffold the Flutter host, keys, bridge, offline store and tests. |
| `/valence release` | Build, sign and stage an OTA bundle. Prints the upload commands and uploads only after you confirm. |
| `/valence doctor` | Read-only audit of versions, generated code, policy checks, signatures and tests. |

## Website link associations

`valence assetlinks --package <Android applicationId> --fingerprints <SHA256,...> --out <public directory>` writes `.well-known/assetlinks.json`. `valence aasa --app-id <TEAMID.bundle.id> --out <public directory>` writes `.well-known/apple-app-site-association`. Inputs are validated and existing files are refused. These commands need no Valence config, perform no deployment and do not register native filters. See [deep-link setup](/docs/guides/deep-links/).

Windows SDK discovery is bounded too. If `where.exe flutter.bat` misses Flutter or fails without a timeout or signal, doctor uses a bounded Node scan of PATH for `flutter.bat` and `flutter.exe`, accepting quoted entries and either slash style, then runs the resolved launcher. A failed or timed-out scan remains FAIL; a completed no-match reports Flutter unavailable. A failed lookup names the discovery step and points at PATH. Check the launcher with `Get-Command flutter` in PowerShell and put the SDK bin directory first on PATH, then rerun doctor; finding the launcher does not prove Flutter itself can run. Update the vendored CLI for this correction.
