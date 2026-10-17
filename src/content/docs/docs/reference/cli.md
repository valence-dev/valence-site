---
title: CLI reference
description: Every command and flag of the valence CLI (keygen, codegen, bundle, verify, pointer, seed) and the create-valence wizard, with example output.
sidebar:
  order: 1
---

Valence has two command-line entry points. The **wizard** (`create-valence`) sets up a project and passes any other command through to the **CLI** (`valence.mjs`), which the wizard also copies into your repo so CI needs no install. Both need Node.js 22.13 or later, and the CLI has no dependencies.

```sh
node valence/valence.mjs <command> [options]     # the vendored CLI
npx create-valence@latest <command> [options]    # the wizard, which also forwards CLI commands
```

All CLI commands read `valence/valence.config.json` and print their result as JSON on success. On failure they print `valence: <message>` to stderr and exit with status 1. Add `--root <dir>` to run against another project root (default `.`). `--help` or `-h` prints the usage text.

## `version`

Prints the CLI version. `/valence doctor` compares it with the skill's copy.

## `keygen`

Creates a new Ed25519 key in `~/.valence/keys/<appId>.<keyId>.pem` (mode `0600`) and adds the public half to `valence/keyring.json`.

```json
{ "file": "/home/you/.valence/keys/com.example.app.k1.pem", "publicKey": "<base64 raw key>" }
```

It refuses to write inside a git work tree, to reuse a `keyId` already in the keyring, or to overwrite an existing key file. To rotate, set a new `keyId` in the config and run it again.

## `codegen [--check]`

Reads `valence/bridge.schema.json`, `valence.config.json` and `keyring.json`, and writes `bridge.g.ts`, `bridge.g.dart` and `config.g.dart`. It only rewrites files whose content changed.

| Flag | Meaning |
|---|---|
| `--check` | Write nothing. Exit non-zero and list the stale files if any generated file differs. Run it in CI. |

It also enforces the additive-only rules against the schema recorded by the last `bundle --store`. See the [bridge guide](/docs/guides/bridge/#evolve-the-schema-safely).

## `bundle`

Signs the web build.

```sh
node valence/valence.mjs bundle [--builtin | --store] [--floor N] [--requires-bridge N] [--urgent] [--key file]
```

| Flag | Meaning |
|---|---|
| *(none)* | Write a signed OTA bundle to `.valence/dist-ota/<appId>/`, ready to upload. |
| `--builtin` | Write the built-in bundle into the host's `assets/valence/builtin/` instead. |
| `--store` | Like `--builtin`, for a build you submit to the stores. Also records the reviewed routes and bridge schema in `.valence/baseline.json`. |
| `--floor N` | Set the manifest's floor. Must not be below the current floor. |
| `--requires-bridge N` | The minimum host bridge version. Defaults to the schema `version`, which is usually **not** what you want for an OTA release — see below. |
| `--urgent` | Set `urgent: true` in the manifest. |
| `--key <file>` | Sign with this private key file instead of the default path. Cannot be combined with `VALENCE_SIGNING_KEY`. |

Output:

```json
{ "seq": 1760611200, "files": 41, "manifest": ".valence/dist-ota/com.example.app/manifests/1760611200.json" }
```

`seq` is `max(clock seconds, baseline.lastSeq + 1, baseline.storeSeq + 1, highest local manifest + 1)`, so it stays increasing even with a slow clock or two builds in one second. Warnings go to stderr as `warning: ...`: a new top-level route, an inactive route check, a `.wasm` file, a relative asset URL in the entry page, and `requires.bridge` rising above the shipped store build.

### `requires.bridge` is a one-way door

It defaults to the bridge schema's `version`. That is right for `--store`, and wrong for most OTA releases. Check 5 means a host below that number refuses the bundle — and refuses **every later release too**, including a one-word copy fix or a security patch, because each one inherits the same default. The `has()` guard exists precisely so one bundle can serve old and new hosts; this default undoes it.

So on an OTA build, pass the bridge version of the oldest store build you still support:

```sh
node valence/valence.mjs bundle --requires-bridge 2
```

`bundle` warns whenever the value lands above the version recorded by your last `--store` build, and tells you which number to pass. It stays quiet when a store build raises the floor itself.

**It also warns when you pin it *below* the schema version,** listing the methods that then need a `has()` guard. That is the other half of the trap: a bundle pinned to 1 which calls a `since: 2` method *unguarded* passes check 5 on every bridge-1 host, loads fine, and throws `E_UNSUPPORTED` on every call — a feature dead in the field with no build-time and no store signal.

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

There is no `doctor` in `valence/valence.mjs`. The static health check is in the wizard, and the full audit is a Claude Code command:

```sh
npx create-valence@latest doctor      # config, vendored CLI version, skill, codegen freshness, built-in bundle, key, .gitattributes
claude "/valence doctor"              # the full read-only audit, including the policy and security checks
```

Running `doctor` against the vendored CLI tells you this rather than failing as an unknown command. Note that the wizard's checks are static — they assert that strings appear in files — so a green run is not evidence that the host's update state machine is correct. That is what the spec's test matrix is for.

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

Each `<bucket>.json` in the directory holds `{ "schema": n, "rows": [{ "k", "v", "u", "d" }] }`. The output is the host's `assets/valence/seed.db`. See [Data and sync](/docs/guides/data-and-sync/#seed-the-first-launch).

```json
{ "out": "mobile/assets/valence/seed.db", "counts": { "schedule": 120 } }
```

## The wizard: `create-valence`

| Command | Meaning |
|---|---|
| `npx create-valence@latest [init]` | Detect the project, write config, keys and generated code, install the Claude skill, and offer to launch Claude Code. |
| `npx create-valence@latest update` | Update the vendored CLI, skill and agents to this version. Edits you made are kept, with backups. |
| `npx create-valence@latest doctor` | Quick health check. The full audit is `claude "/valence doctor"`. |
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
