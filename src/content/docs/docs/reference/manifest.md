---
title: Bundle format
description: The static OTA host layout, the unsigned pointer, the signed manifest fields and the canonical order in which a phone verifies a bundle.
sidebar:
  order: 3
---

A release is a set of immutable files on any static host, plus one small pointer that says which release is live.

## Static host layout

```
<OTA_BASE>/<appId>/channels/<channel>.json     pointer      Cache-Control: max-age=60
<OTA_BASE>/<appId>/manifests/<seq>.json        manifest     immutable
<OTA_BASE>/<appId>/manifests/<seq>.json.sig    signature    immutable
<OTA_BASE>/<appId>/files/<sha256-hex>          file bytes   immutable, content-addressed
```

Upload order: **files, then manifests, then the pointer last.**

## The pointer

```json
{ "seq": 43, "rollout": 10 }
```

The pointer is unsigned, so the rollout can change without re-signing. Hosts decode it strictly: `seq` must be an integer of at least 1 and `rollout` an integer from 0 to 100. Anything else means "no update".

An attacker who controls the CDN can freeze phones on their current bundle, by never advancing the pointer, and can change who is in the rollout. They cannot serve unsigned code, change any signed field, push a phone below its floor or serve a manifest under a different `seq`.

## The manifest

```json
{
  "format": 1,
  "appId": "com.example.app",
  "seq": 43,
  "version": "2026.10.15+43",
  "floor": 40,
  "requires": { "bridge": 3, "data": { "schedule": 2 } },
  "entry": "index.html",
  "csp": "default-src 'self'; script-src 'self' 'sha256-…'; … frame-src 'none'; object-src 'none'",
  "urgent": false,
  "routes": ["/", "/schedule", "/settings"],
  "files": { "index.html": { "h": "<64 lowercase hex>", "n": 1834 } },
  "createdAt": "2026-10-15T10:00:00Z",
  "keyId": "k1"
}
```

| Field | Meaning |
|---|---|
| `format` | The manifest format. Currently `1`. New formats get a new number. |
| `appId` | Must equal the host's app id. |
| `seq` | A strictly increasing integer. It is the bundle's identity. |
| `version` | For display only. |
| `floor` | The lowest `seq` a phone may run after committing this bundle. Phones keep a high-water mark that never goes down. Raise it when a release fixes a security bug. **It applies to the bundle inside your APK too** — see below. It is also inherited: the next `bundle` with no `--floor` carries it forward. |
| `requires.bridge` | The minimum host bridge version. |
| `requires.data` | The `(bucket, schema)` pairs this UI reads. See [Data and sync](/docs/guides/data-and-sync/#schema-versions-and-the-ui). |
| `entry` | The entry page inside `files`. |
| `csp` | The Content-Security-Policy for the entry page: the hashes of its inline scripts, plus `connect-src` from `sync.base` and `web.connect`. The host sends it as a header. |
| `urgent` | When `true`, this release asks to be offered mid-session rather than at the next launch. It does **not** control `bundle.updateReady`, which fires for every pending bundle, nor `bundle.applyUpdate`, which promotes any `pending`. |
| `routes` | The top-level routes, compared with the last store-reviewed baseline. |
| `files` | Each path maps to `h` (the sha256 in lowercase hex) and `n` (the size in bytes). |
| `keyId` | Which key in the keyring signed this manifest. |

Each `files` path is a relative POSIX path with no empty, `.` or `..` segment, no leading `/`, no backslash and no NUL character.

## The signature

`<seq>.json.sig` is the base64 Ed25519 signature over the **exact manifest bytes**, with no trailing newline. Hosts trim whitespace anyway. The host embeds a keyring `{keyId: publicKey}` and picks the key by `keyId` with an own-property lookup.

## Canonical check order

Every host and every tool verifies in this order, and any failure stops the update:

1. Ed25519 signature over the exact bytes.
2. `appId`.
3. `seq == pointer.seq`.
4. `seq >= state.floor`.
5. `requires`.
6. Every path, hash and size field is well formed.
7. Each downloaded file's sha256 and size.

`valence verify` runs the checks that apply to a bundle on disk. The host runs all seven during an update, described in the [update protocol](/docs/reference/update-protocol/).

## The floor reaches the bundle in your APK

Check 4 does not exempt the built-in bundle, and that is the part worth saying out loud. That bundle is the one artifact every device is guaranteed to have: what a wiped or offline phone falls back to, and the only code a store review ever looked at. A floor above its `seq` retires it **from the client side**, with no store release and no review — and it retires `previous` at the same time, so the fallback ladder is left with `current` and nothing underneath it.

If the floor-raising bundle itself later fails a check — a host upgrade that needs a newer bridge, a corrupt file, an entry in `bad` — the device has nowhere to go. Recovery is a store release with a `seq` above the floor: a full review cycle, which is the thing OTA exists to avoid.

So **`valence bundle --floor N` refuses an `N` above your store build's `seq`** and names the two ways forward:

```
valence: --floor 1792247440 is above the store build's seq 1792221783, so every
device would refuse its own built-in bundle at check 4 and have no fallback
below this release. Raise it to at most 1792221783 to keep the store build
runnable, or ship a store build above 1792247440 first and raise the floor
after it is live.
```

Raising the floor *to* your store seq is allowed and is almost always what you want: it strands every OTA below it and leaves the APK runnable. A `--store` build may raise the floor to its own `seq`, because it is its own fallback. If you already have a floor above your store seq, you get a warning rather than a refusal — the floor carries forward on its own, and refusing would make every later release unbuildable.
