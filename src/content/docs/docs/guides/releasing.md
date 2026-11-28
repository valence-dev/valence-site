---
title: Releasing guide
description: Sign a Valence bundle, upload files before the pointer, ramp the rollout from 10% to 100%, and roll back by releasing the last good commit again.
sidebar:
  order: 6
---

There are two kinds of release. A **store release** ships the host and the built-in bundle. An **OTA release** ships only a new web bundle: fixes, content and changes to features the reviewed build already has. New features go out with a store release. Most releases are OTA.

## Keys

Bundles are signed with Ed25519. Generate a key once:

```sh
node valence/valence.mjs keygen
```

- The private key is written to `~/.valence/keys/<appId>.<keyId>.pem` with mode `0600`. The public key goes into `valence/keyring.json`, which is compiled into the host.
- `keygen` refuses to write a private key inside a git work tree, links included.
- It refuses to reuse a `keyId` already in `keyring.json`. To rotate keys, ship a host that has both keys, then switch signing to the new one.
- In CI, set the `VALENCE_SIGNING_KEY` secret to the PEM contents instead of keeping a file. Do not also pass `--key`.

**Never commit the private key, print it or paste it into a prompt.** `valence bundle` also refuses a key whose public half does not match `keyring.json`.

## Store release

For a submission to the stores (the first release, a new native capability or a new feature area), build the built-in bundle with `--store`:

```sh
node valence/valence.mjs bundle --store
```

`--store` records the routes and the bridge schema the stores reviewed in `.valence/baseline.json`, and prints what it recorded. From then on `codegen` keeps the schema additive-only and `bundle` warns about routes the stores have not seen. A plain `--builtin` build does not record a baseline, so if your CI builds store releases, have that job run `--store`. Commit `baseline.json` with the release.

**Then release again over the air.** A store build gets a higher `seq` than whatever is staged on your channel, and a newer built-in bundle wins — so the store build leaves the channel pointing at a release no phone will ever install again. `bundle --store` warns when that happens. Treat "store build" and "OTA release" as one step, in that order.

**The baseline is append-only.** It is the only record of what the stores reviewed and the only thing the additive-only check compares against, and `--store` is the only command that writes it. A `--store` build whose schema is not additive against the recorded one is now refused outright; `--rebaseline` forces it through with a warning and is only correct when nothing from the old baseline is installed anywhere. Protect the file in review.

## OTA release

1. **Check.** `codegen --check` passes and your web tests pass.
2. **Build and sign.** Build the web app, then:

   ```sh
   node valence/valence.mjs bundle
   ```

   This writes the signed bundle to `.valence/dist-ota/<appId>/`. It rejects native code, warns about a new top-level route since the last store build (stop and decide whether the change needs a store update), and re-verifies its own output.

3. **Commit `.valence/baseline.json`.** It holds `lastSeq`, which keeps `seq` increasing across machines and CI.
4. **Verify** (optional but cheap):

   ```sh
   node valence/valence.mjs verify --manifest .valence/dist-ota/<appId>/manifests/<seq>.json --files .valence/dist-ota/<appId>/files
   ```

5. **Stage the pointer** at a small rollout:

   ```sh
   node valence/valence.mjs pointer --channel production --rollout 10
   ```

   Without `--seq`, the pointer uses the highest manifest in `dist-ota`.

6. **Upload, in this order:** files, then manifests, then the pointer **last**, so no phone ever sees a pointer to missing files.
7. **Ramp** the rollout from 10 to 50 to 100 by running `pointer` again with a higher `--rollout` and uploading the pointer. Watch for ready timeouts and crash reports between steps.

### Upload layout

```
<OTA_BASE>/<appId>/channels/<channel>.json      pointer      Cache-Control: max-age=60
<OTA_BASE>/<appId>/manifests/<seq>.json         manifest     immutable
<OTA_BASE>/<appId>/manifests/<seq>.json.sig     signature    immutable
<OTA_BASE>/<appId>/files/<sha256-hex>           file bytes   immutable, content-addressed
```

With any static host, the same shape applies. For example, with the AWS CLI:

```sh
OUT=.valence/dist-ota/com.example.app
aws s3 sync "$OUT/files"     s3://my-ota/com.example.app/files     --cache-control "public, max-age=31536000, immutable"
aws s3 sync "$OUT/manifests" s3://my-ota/com.example.app/manifests --cache-control "public, max-age=31536000, immutable"
aws s3 sync "$OUT/channels"  s3://my-ota/com.example.app/channels  --cache-control "max-age=60"
```

Files are content-addressed, so uploading an unchanged file again is harmless. `wrangler r2 object put`, `gsutil rsync` and `rclone` work the same way.

### Options on `bundle`

| Flag | Use |
|---|---|
| `--floor N` | Raise the lowest `seq` a phone may run after this release. Use it only when a release fixes a security bug. It can never go back down. |
| `--requires-bridge N` | Set the minimum host bridge version this UI needs. On an OTA build it defaults to the bridge version of your last `--store` build (recorded in `.valence/baseline.json`), or to the schema `version` before any store build. `--builtin` and `--store` builds default to the schema `version`. If an older store build than the last one is still installed, pass its bridge version, and guard newer calls with `has()`. [Why](/docs/reference/cli/#requiresbridge-is-a-one-way-door). |
| `--urgent` | Mark the release as one the web app should offer to apply now, rather than waiting for the next launch. `bundle.updateReady` fires either way, so this is a hint to your own page, not a switch on the event. |
| `--key <file>` | Sign with a specific private key file. |

## What phones do with it

Each phone checks the pointer on UI start, on resume, every 30 minutes in the foreground, and on live-interface connectivity reports in the foreground. A phone joins the rollout when `fnv1a32(installId + ":" + seq) % 100` is below the pointer's `rollout`. The install id is a random UUID created on first launch, never a device id. The new bundle becomes pending, runs as a trial on the next launch and commits when the page calls `ready()`. See the [update protocol](/docs/reference/update-protocol/).

## Roll back

**Rolling back means rolling forward.**

1. Check out the last good web commit and build it.
2. Run `valence bundle`. It gets a new, higher `seq`.
3. Point the channel at it and upload.

Pointing the channel at an older `seq` only cancels downloads that are pending. Phones that already committed the bad bundle keep it until something newer arrives. Phones still trying a bad bundle revert on their own after two failed starts.

**A rollback is only free if your web build is reproducible.** Phones download by file hash, so rebuilding the last good commit re-uses every blob already in their content-addressed store and the rollback costs nothing on the wire. A build that stamps a timestamp, a random chunk name or a build id into its output changes those hashes, so the same source becomes a full download for every phone — exactly when you are in a hurry and some of them are on a bad connection. Pin your toolchain versions and keep build-time randomness out of the output.

**SvelteKit stamps a timestamp by default.** Unless you set [`version.name`](https://svelte.dev/docs/kit/@sveltejs-kit-vite#Config-version), `_app/version.json` holds the build time, so every rebuild changes a couple of files. In SvelteKit 3, add it to the existing `sveltekit({...})` options in `vite.config.ts` or `vite.config.js`:

```js
// Inside your existing Vite plugins array; keep the adapter and other options.
sveltekit({
  // ...your existing options
  version: { name: 'local-release-1' },
})
```

Older SvelteKit projects set `kit.version.name` in `svelte.config.js`:

```js
// Inside the existing kit object; keep the adapter and other options.
version: { name: 'local-release-1' },
```

Use a label fixed for that source revision and reuse it when rebuilding the same source. Change it for a new revision. A source commit supplied by your build system also works; a fixed local label needs no Git subprocess. See the [static build configuration](/docs/guides/web-app/#sveltekit-static-build) for both complete config locations.

**Next.js stamps a random build id by default.** Every `next build` writes a new id into `index.html`, `404.html` and every RSC payload (the `__next.*.txt` files and `_next/static/<buildId>/`), so a rebuild of identical source changes about a third of a small app's files. Pin it with [`generateBuildId`](https://nextjs.org/docs/app/api-reference/config/next-config-js/generateBuildId):

```ts
// next.config.ts
import { execSync } from 'node:child_process';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'export',
  generateBuildId: async () => execSync('git rev-parse HEAD').toString().trim(),
};

export default nextConfig;
```

`npm create valence@latest` warns when either setting is missing. To check, build and bundle the same commit twice and compare the two manifests in `.valence/dist-ota/<appId>/manifests/`: every entry in `files` should have the same `h` (its SHA-256).

## What the pointer can and cannot do

The pointer is unsigned, so the rollout can change without re-signing. If your CDN is compromised, an attacker can freeze phones on their current bundle or change who is in the rollout. They cannot serve unsigned code, change any signed field, push a phone below its floor or serve a manifest under a different `seq`.

## Next

- [Bundle format](/docs/reference/manifest/)
- [Troubleshooting](/docs/reference/troubleshooting/)

## Store bridge baseline and channels

OTA builds default `requires.bridge` to the newest recorded store baseline, with current schema as fallback before any store build. Built-in/store builds use the current schema. For example, if your last `--store` build recorded bridge 20 and the schema is now 21, a plain `bundle` writes `"requires": { "bridge": 20 }`, so phones on that store build still take the release, and anything added in 21 must be guarded with `has()`. The warning lists those methods and events. If an older store build is still supported, pin its version explicitly. Set `ota.channel` before codegen and rebuild the host to follow beta; `pointer --channel beta` publishes there. Bundles remain channel-neutral.
