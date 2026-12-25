---
title: Release status
description: What is stable in Valence 0.5, what may still change before 1.0, what has not been proven yet, and how to report a problem or a vulnerability.
sidebar:
  order: 3
---

Valence 0.5 is the first full release for Android, and it is still before 1.0. It is usable today, and the parts that protect your users are designed not to move. Other parts will change as the first apps run on it. This page says which is which, so you can decide what to build on. For what changed in this release, read the [0.5.0 release notes](/releases/0-5-0/).

## Designed to stay stable

These follow an additive-only rule: fields and methods can be added, but an existing one never changes its meaning. A breaking change would get a new `format` number or a new method name instead.

- **The bundle format** (`format: 1`): the pointer, the signed manifest and the content-addressed files. See [Bundle format](/docs/reference/manifest/).
- **The check order** a phone uses to verify a bundle: signature, `appId`, `seq`, floor, `requires`, path, hash and size fields, then each file.
- **The update protocol**: pending, trial, `ready()` to commit, two failures to mark a bundle bad, rollback by rolling forward. See [Update protocol](/docs/reference/update-protocol/).
- **The bridge schema rules**: once a store build ships a method, event or type, it cannot change or disappear; new ones need a higher `since`.

## May still change before 1.0

- **CLI commands and flags** of `valence.mjs` and the `create-valence` wizard.
- **The native toolchain floor.** 0.5 raised it to Flutter 3.47, compileSdk 37, AGP 9.1.1 and Gradle 9.3.1, because a dependency did. A later release can raise it again; the [migration guide](/docs/getting-started/migrating-to-0-5/) for each one says what to change.
- **Config fields** in `valence.config.json`, beyond the ones documented today.
- **The runtime packages' APIs.** The host is [`valence`](https://pub.dev/packages/valence) and the web client is [`@getvalence/bridge`](https://www.npmjs.com/package/@getvalence/bridge). Their *behaviour* is the spec and is meant to stay stable; the Dart and TypeScript surfaces around it may still gain or rename things before 1.0. Pin a range and read the changelog before upgrading.
- **The docs**, as real apps find gaps.
- **The auth surface.** `auth.setToken` (with its account switch), `auth.hasToken`, `auth.account` and `secure.*` are new in 0.4 and no app has run them in production yet. The *shape* — you log the user in, the host carries the token — is settled; the method set may grow (per-request scoping and a biometric gate are both missing).

## Not proven yet

- **No production app runs on Valence yet.** The CLI, the spec, code generation, the host package and the TypeScript client all have test suites — the host package runs the whole §8 matrix — but nothing beats real users on real phones.
- **App review.** The store rules Valence follows are quoted in the [store policy guide](/docs/guides/store-policy/), but reviewers judge each app. No tool can promise approval.

If you ship with Valence before 1.0, start every release at a small rollout, and keep a store build ready as your fallback plan.

## Report a problem

- **Bugs, unclear docs and missing features:** [open an issue](https://github.com/valence-dev/valence/issues/new). Include your `valence version`, your web framework and what you expected.
- **Security issues:** do not open a public issue. Use the private reporting described in the repository's `SECURITY.md`.
- **Help setting it up in your app:** write to [hello@getvalence.dev](mailto:hello@getvalence.dev).

## What happens at 1.0

1.0 means a reference app has shipped through both stores on Valence, the host runtime is a versioned package, and the CLI and config are frozen under the same additive-only rule as the bundle format.

## Lifecycle, connectivity and update status

Bridge version 6 adds `app.lifecycle`, `app.online` and `sync.done` as events, and `app.state` and
`bundle.status` as methods. All five are additive: an app that never declares them keeps working, and
`has()` is the gate on a store build older than this — `has()` on the name itself, since all five are
names rather than grown params. Not `app.info().bridge >= 6`: that is your app's own schema version.

Two of them answer a question the page could not previously ask at all. `app.lifecycle` fires on the way
*out* as well as in, so a page can persist on `background`; `bundle.status` names why the last check stopped. The current full status has twelve reasons, including `needsStoreUpdate`; legacy shapes map that value to `rejected`. Keep an unknown-value fallback. It explains why
an update check ended, where before a healthy rollout gate, a release still pulling its data and a
release signed with the wrong key were one indistinguishable silence. `app.online` is interface state
and deliberately **not** reachability, so pair it with `SyncResult.reason` rather than replacing it.
See [Lifecycle, connectivity and updates](/docs/guides/lifecycle/).

## Existing APIs

[Your own backend](/docs/guides/your-backend/) documents `http.request` (since 4; version 3 provides batch reads and sync status), its generated `HttpResponse {status, headers, body}`, and the reference REST sync adapter. Regenerate and ship a store build for the new method and compiled `http.origins` origins; guard calls on older hosts with `has()`. The host attaches the stored auth token, returns redirects without following them, caps request bodies at 64 KiB, decompressed response bodies at compiled http.maxBodyBytes (default 65536, range 1..262144), and headers at 16 KiB, and applies a 20-second deadline. An authenticated 401 also emits `auth.expired` once per request (`E_TIMEOUT` for the deadline, `E_OFFLINE` when the OS reports no network interface, `E_INTERNAL` otherwise; size refusals name the size and the limit; `http.cookieJar` optionally gives one compiled origin a host-held cookie jar, so a cookie-paired CSRF token can be completed without the page ever seeing a cookie, and without it a session-cookie API is out of scope). Native HTTP is online RPC; offline records still need SQLite and the sync protocol. Android is tested; iOS is experimental and untested.

## Adaptive UI

The host publishes safe-area CSS variables and follows Android system text size. Schema 7 adds app.appearance; optional AppInfo.fontScale can be added without changing old fields. Existing pages need inset padding and flexible text sizing. [Setup and accessibility checks](/docs/guides/accessibility/). iOS is experimental and untested.

## Task restoration

Schema 8 adds `state.save({json})` and `state.restore()` for a task-local UI blob (65,536 JSON UTF-8 bytes). ValenceApp restores the local path/query/hash after OS process reclamation. Explicit task closure starts fresh; a different bundle seq clears the snapshot. Save promptly and keep durable records in SQLite. iOS is experimental and untested. [Setup and limits](/docs/guides/state-restoration/).

## Deep links

Schema 9 adds [deep links and routing](/docs/guides/deep-links/): Android App Links, custom schemes, a History API helper and website association generators. iOS is experimental and untested. Real verification requires your own HTTPS domain and app-signing certificate.

## Permissions

Schema 10 includes seven OS permission kinds behind a store-compiled allowlist. Add native declarations and ship a host update before using them. Android is the validation target; iOS is experimental and untested. See [Permissions](/docs/guides/permissions/).


## Local reminders

Schema 11 adds built-in local reminders: notify.schedule/cancel/pending/channels.set, notify.permission, consuming notify.initial, notify.tapped/notify.action and best-effort badge.set/clear. Opt in with notifications.enabled, regenerate, install native receivers/icon/desugaring and ship a store build. Exact requests report downgrades honestly; one-shot epoch times need no device timezone lookup. Images are bounded PNG/JPEG bytes; every action opens the UI. iOS is experimental and untested. [Setup and API details](/docs/guides/local-notifications/).

## Push validation

Remote push is opt-in in schema 12: `push.token`, passive/explicit `push.permission`, consuming `push.initial`, `push.received`, `push.tapped` and `push.tokenChanged`. Install the optional `valence_push` package and pass `createFirebasePush()` after Firebase initialization; core-only hosts do not include Firebase. Exact data-only sync hints use the existing native sync without touching OTA state. Android notification images use FCM background display; foreground messages reach the page. **Remote push (FCM) was built and run on Android, end to end. That covers foreground, background, killed-process sync, notification taps and image notifications. Token rotation has not been observed yet. iOS is experimental and untested.** See [Remote push](/docs/guides/remote-push/) for the required native setup, top-level background callback, images and test checklist.

## Live development

`valence dev` runs a Vite-compatible server and prints the debug Flutter command. The native bridge and HMR share the owned loopback origin. Release/profile builds exclude the proxy even with the define supplied. Native and schema changes still require a rebuild. Use test accounts and validate signed releases without the define. [Development guide](/docs/guides/development/). iOS is experimental and untested.

## Image sharing

Schema-14 native image sharing accepts small inline PNG/JPEG bytes or an active signed bundle image, with a caption. A store build adds the method. [Limits, error handling and existing custom methods](/docs/guides/image-sharing/). iOS is experimental and untested.

Schema 15 adds nullable builtins, persisted sync reason and signed pending urgency. [Capability revisions and durable status](/docs/guides/capabilities-and-status/) explains the schema opt-in, older-host fallbacks and scope limits.

## Store-host updates

Revision 17 adds `needsStoreUpdate`, nullable `BundleStatus.requiredBridge` and
`minHost`, and fixed-destination `app.openStore()` (since 17). A signed manifest
`minHost` can require a newer native host and is cached for offline blocking.
Older schemas keep `rejected`; older runtimes cannot be forced. iOS uses the
store-compiled numeric `store.iosAppId`. iOS is experimental and untested.
See [Forcing an update](/docs/guides/forcing-an-update/) for setup, signed
withdrawal, rollout limits and retained-data behavior.
