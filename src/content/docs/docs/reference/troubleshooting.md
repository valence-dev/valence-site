---
title: Troubleshooting
description: Error messages from the valence CLI and the host, with what each one means and how to fix it, plus why a phone may not take an update.
sidebar:
  order: 6
---

CLI errors print as `valence: <message>` and exit with status 1. This page lists the messages you are most likely to meet.

## Configuration

| Message | Cause and fix |
|---|---|
| `appId must look like com.example.app` | `appId` in `valence.config.json` needs at least two dot-separated parts that start with a letter. |
| `web.out and web.lib are required` | Add both paths to `valence.config.json`. |
| `host.dir is required` | Add `host.dir`, for example `"mobile"`. |
| `writable bucket "x" must not be in data` | A bucket is either read-only (`data`) or writable (`writable`), not both. Writable buckets never change schema. |

## Keys

| Message | Cause and fix |
|---|---|
| `refusing to write a private key inside a git work tree` | The key directory is inside a repository. Use the default `~/.valence/keys`. |
| `keyId "k1" is already in keyring.json` | Get that key's private half from your secret store, or set a new `keyId` to rotate. |
| `key already exists: <file>` | A key file with this name exists. Set a new `keyId`. |
| `signing key not found: <file>` | Run `valence keygen`, or set `VALENCE_SIGNING_KEY`. |
| `both VALENCE_SIGNING_KEY and --key are set` | Pass only one. |
| `the signing key does not match keyring.json["k1"]` | The private key is not the pair of the committed public key. Use the right key, or rotate. |
| `keyring.json is empty. Run "valence keygen" first.` | `codegen` needs at least one public key to compile into the host. |

## Building a bundle

| Message | Cause and fix |
|---|---|
| `web build output not found: <dir>` | Build the web app first, and check `web.out`. |
| `entry index.html is missing from <dir>` | The entry file is not in the build output. Check `web.entry`. |
| `native code is not allowed in an OTA bundle: <file>` | A file with a native extension is in your build. Remove it. See the [store policy guide](/docs/guides/store-policy/). |
| `--floor N is below the current floor` | The floor only goes up. Use a value at least as high as the one in `baseline.json`. |
| `floor N is above this bundle's seq` | The floor cannot exceed the bundle's own `seq`. |
| `warning: new top-level route since the last store build` | Not an error. A new feature area should ship with a store update. Decide before releasing. |

## Verifying

| Message | Cause and fix |
|---|---|
| `bad manifest signature` | The manifest was changed after signing, or signed with a key that is not in the keyring. Rebuild. |
| `unknown keyId` | The manifest names a key that is not in `keyring.json`. |
| `manifest is for X, not Y` | A bundle for another app. Check `appId`. |
| `unsupported manifest format` | The host or tool is older than the bundle. Update it. |
| `unsafe path in manifest` | A file path has `..`, a leading `/` or a backslash. |
| `missing file` / `hash mismatch for <file>` | A file is absent or changed after signing. Rebuild and upload everything again. Check `.gitattributes` if the built-in bundle was changed by line-ending conversion. |
| `no manifest files found under <dir>` | `--files` is pointing at the bundle directory instead of its content-addressed `files/` subdirectory. The message names the right one when it can see it. |

## Pointer and seed

| Message | Cause and fix |
|---|---|
| `--rollout is required (0..100)` | Pass `--rollout`. |
| `no manifests in dist-ota; pass --seq` | Run `valence bundle` first, or give `--seq`. |
| `bad channel name` | Use letters, digits, `_` and `-`. |
| `schema N does not match valence.config.json data.<bucket>` | The seed file's `schema` must equal the bucket's number in `data`. |
| `every row needs a string "k"` | Seed rows look like `{k, v, u, d}`. |
| `warning: data bucket "x" has no seed file` | The bucket is empty until the first online sync. Add a seed file to make the first launch work offline. |

## Bridge schema

| Message | Cause and fix |
|---|---|
| `generated files are stale, run "valence codegen"` | Run `codegen` and commit the result. |
| `unknown type "X"` | Define it under `types`, or use a built-in type. |
| `bad or reserved field name` / `bad or reserved type name` | The name collides with Dart or a reserved word. Rename it. |
| `<kind> "x" shipped in a store build and cannot be removed` / `cannot change` | The schema is additive-only. Add `x.v2` with a higher `since`. If `x` is a method of your own that nothing calls any more, mark it [`"retired": true`](/docs/guides/bridge/#retiring-a-method-you-no-longer-call) instead of removing it. |
| `"x" cannot be retired: ...` | A built-in, `app.ready`/`app.info` and a plugin method are not yours to retire: the first two already work and a plugin method is answered by its native registration. |
| `is new since the store build, so it needs since > N` | Give new methods `since` above the shipped `version`, and bump `version`. |
| `schema version went down` | Never lower `version`. |
| `TS2554: Expected 1 arguments, but got 2` in `bridge.g.ts` | The installed `@getvalence/bridge` is older than the `valence codegen` that wrote the file, so it has no event table. Upgrade the package — `npm install @getvalence/bridge@latest` — and keep the two halves on one version. **Do not silence it:** JavaScript discards the extra argument, so `has()` would answer `false` for every event, on every host, for ever. |
| `TS2554: Expected 2 arguments, but got 1` in `bridge.g.ts` | The reverse: the generated file predates event gating. Run `valence codegen` and commit the result. |

## A phone does not take an update

Work down the list. Each step is a reason the phone may rightly stay put:

1. **Pointer.** Is the pointer uploaded last, with a `seq` above the phone's `current`?
2. **Rollout.** A phone joins only when `fnv1a32(installId + ":" + seq) % 100` is below `rollout`. At 10%, most phones wait.
3. **Bad list.** After two failed trials the phone adds the `seq` to `bad` and ignores it. Release a fixed build, which gets a new `seq`.
4. **Floor.** A bundle below the phone's floor is refused.
5. **Requirements.** Two separate reasons, both of which look identical from outside — the pointer and manifest are fetched and verified, and then nothing happens.
   - **Bridge.** The bundle may need a newer `requires.bridge` than the installed host. OTA defaults to the last recorded store schema version, or the local schema version before a baseline. Use a lower [`--requires-bridge`](/docs/reference/cli/#requiresbridge-is-a-one-way-door) with guarded calls to serve older hosts.
   - **Data.** The bundle may require a `(bucket, schema)` pair the phone does not hold, and step 7 pulls it before the bundle can become pending. An offline phone rightly waits. A host should log which pair it is waiting for; if yours does not, that is the first thing to add.
6. **Verification.** A failed check logs and stops. Run `valence verify` against what you uploaded.
7. **Timing.** Phones check on UI start, on resume, every 30 minutes in the foreground, and on live-interface connectivity reports while foregrounded, and a new bundle applies at the **next** launch, not mid-session (unless it is `urgent`).

## A blank white screen on a nested route

The page never ran, so nothing in it can report anything. Almost always the entry page's asset URLs are relative: with Vite's `base: './'` the page asks for `./assets/app.js`, the host's fallback served that page for `/profiles/p-1`, and the WebView resolved the asset to `/profiles/assets/app.js` — which has a file extension and so is a genuine 404.

A cold start always loads `/`, so it only appears after a reload, a back gesture onto a nested route, or an iOS resume that could not reclaim the socket. Build with `base: '/'` in Vite or use the [SvelteKit asset configuration](/docs/guides/web-app/#sveltekit-static-build); `paths.base: ''` alone does not control relative asset URLs; `valence bundle` warns if it spots one. Then check that you passed the package a logger, so it [forwards the WebView's console output](/docs/guides/host/#read-the-webviews-logs), because without it this failure is invisible.

The same shape with a host route — a photo or a PDF at an id the host does not know — shows as a blank `<img>` rather than an error, because the extensionless fallback answers it with **HTTP 200 and your entry page's HTML**. Host routes belong under [`/_host/`](/docs/guides/host/#returning-a-file-to-the-page), matched before the manifest.

## A bundle never commits

The page must call `ready()` from the page serving the trial. If it does not arrive within 15 seconds of foreground time, the phone counts a failure. Check that `connect()` and `ready()` run in the root layout, that no startup code throws and that `ready()` is not blocked behind a network request.

Then check **which screens** reach the call. The rule is one `ready()` per page load **on every path that paints**, and the usual bug is putting it at the end of the data load — the only path that was being tested. A first-run gate that asks the user a question, an empty state, a permission prompt, an error screen and an offline screen all paint without that load ever finishing, and on a fresh install one of them is the entire first launch. The phone then rolls back code that was never broken, and the symptom points at the update system instead of at the one silent screen. Put the call in a `finally`, or in a mount effect every rendered path reaches.

## The update says `committed`, but the app is still the old one

A bundle file served `Cache-Control: immutable` cannot be replaced. The URL is the same in every release — the path comes from your web build and the host keeps its port across launches — so the WebView uses its stored copy and the new code never runs. The update log is clean, because a trial only needs *some* page to call `ready()`, and the old page does.

Valence's package serves bundle files `no-cache` with the file's sha256 as an `ETag`, which fixes this. If you wrote your own host, or you are on 0.3, that header is the bug. Content-hashed file names are not a defence: anything copied out of `public/` keeps its name across releases.

To confirm it on a device, fetch the asset from the host's own server and compare it with the screen:

```sh
adb forward tcp:9999 tcp:<the host's port>
curl -i http://127.0.0.1:9999/assets/index-Ba1jK_XS.js | head -20
```

Bytes that contain your change, next to a screen that does not, with `max-age=31536000, immutable` in the headers, is this.

Still stuck? Open an issue in the [Valence repository](https://github.com/valence-dev/valence/issues).

## The app's storage keeps growing, far past the media the user has

Count the published host files. Every `publishHostFile` call writes a separate
durable copy, even for identical bytes, and nothing collects them: one test app
reached 10,155 files and 963 MiB against 224 KiB of source media, because its host
republished on every read of a row.

```sh
adb shell run-as <your.package.id> sh -c 'ls files/valence/host | wc -l; du -sk files/valence/host'
```

Two bugs produce it, and they need different fixes. **Publishing per read** is the
common one: persist the returned URL in the row the first time and reuse it, rather
than calling `publishHostFile` whenever an image renders. **Copies nothing
references** are the rest — a delete path that removed the row but not the
publication, or a crash between the publish and the insert. Revoke the first kind
where the row is deleted, and reconcile the second:

```dart
for (final file in await valence.listHostFiles()) {
  if (!myRowsReference(file.url)) await valence.revokeHostFile(file.url);
}
```

Do not sweep that directory by age or file count from the shell, and do not tell a
user to clear app data: durable rows may still hold those URLs, and clearing data
also destroys the database and any unsent writes. See
[publication lifetime](/docs/guides/host/#publication-lifetime-revocation-and-reconciling).
