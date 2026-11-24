---
title: Typed bridge guide
description: Define bridge methods and events once in bridge.schema.json, generate the Dart and TypeScript code, and evolve the schema without breaking old apps.
sidebar:
  order: 2
---

Native methods can also come from [plugin fragments](/docs/guides/plugins/).
Codegen merges config `plugins` into the same typed methods/events and strict
dispatcher. Reserved namespaces and collisions are errors; shipped fragments
are frozen by the store baseline just like the app schema.

The bridge is how your web app calls native code. You describe it once in `valence/bridge.schema.json`. `valence codegen` then writes the Dart interface for the host and the TypeScript types for the web app, so the two cannot drift apart.

The *runtime* on both sides is a package — [`valence`](https://pub.dev/packages/valence) and
[`@getvalence/bridge`](https://www.npmjs.com/package/@getvalence/bridge) — so what codegen emits is only
the part that depends on your schema. That is also why the built-in methods below need no code from you.

## The schema

```json
{
  "version": 2,
  "methods": {
    "app.ready":    { "since": 1, "params": {}, "returns": "void" },
    "data.get":     { "since": 1, "params": { "bucket": "string", "key": "string" }, "returns": "json?" },
    "data.list":    { "since": 1, "params": { "bucket": "string", "prefix": "string?", "limit": "int?" }, "returns": "Row[]" },
    "sync.now":     { "since": 1, "params": { "buckets": "string[]?" }, "returns": "SyncResult" }
  },
  "events": {
    "sync.changed": { "since": 1, "payload": { "buckets": "string[]" } }
  },
  "types": {
    "Row":        { "key": "string", "value": "json", "usn": "int" },
    "SyncResult": { "buckets": "string[]", "changed": "int", "offline": "bool", "reason": "string?" }
  }
}
```

The wizard writes the full default schema. Its `version` is the template's revision (around 20, with every built-in declared), not 1, so a generated project starts there and your own methods take `since` values above it. These are the **built-in** methods: the `valence` package
implements all of them, and the generated `ValenceBuiltins` delegates to it, so a fresh host has them
working before you write a line.

| Method | Params | Returns |
|---|---|---|
| `app.ready` | none | `void` |
| `app.info` | none | `AppInfo` (`platform`, `host`, `bridge`, `bundle`, `locale`) |
| `app.state` | none | `AppState` (`lifecycle`, `online`) |
| `data.get` | `bucket`, `key` | `json?` |
| `data.list` | `bucket`, `prefix?`, `limit?`, `after?` | `Row[]` |
| `data.count` | `bucket`, `prefix?` | `int` |
| `data.put` | `bucket`, `key`, `value?` | `void` |
| `sync.now` | `buckets?` | `SyncResult` (`buckets`, `changed`, `offline`, `reason`) |
| `prefs.get` | `key` | `string?` |
| `prefs.set` | `key`, `value?` | `void` |
| `open.external` | `url` | `void` |
| `bundle.applyUpdate` | none | `void` |
| `bundle.status` | none | `BundleStatus` (`serving`, `pending`, `trial`, `reason`, `offered`, `checkedAt`) |
| `secure.get` | `key` | `string?` |
| `secure.set` | `key`, `value` | `void` |
| `secure.delete` | `key` | `void` |
| `auth.setToken` | `token?`, `account?`, `discardPending?` | `void` |
| `auth.hasToken` | none | `bool` |
| `auth.account` | none | `string?` |

And the events: `sync.changed` (`buckets`), `sync.done` (`result`), `bundle.updateReady` (`seq`), `app.resumed`, `app.lifecycle` (`state`), `app.online` (`online`) and `auth.expired`.

`data.getMany` and `sync.status` arrived at version **3**, `http.request` at **4**, `data.count` plus `data.list`’s `after` cursor at **5**, and `app.state`, `bundle.status`, `sync.done`, `app.lifecycle` and `app.online` at **6** — see [Lifecycle, connectivity and updates](/docs/guides/lifecycle/).

`secure.*`, `auth.setToken`, `auth.hasToken` and `auth.expired` arrived at schema **version 2**; [Login and secrets](/docs/guides/auth/) covers what they do and how an app on version 1 takes them. `auth.account` and `auth.setToken`'s two account params are newer still, at **13** — [Signing users in and out](/docs/guides/accounts/).

### A built-in's `since` is reserved

Your app's schema `version` and each name's `since` record your app's own history.
A new method or event needs `since` above the shipped store schema version, and
`version` must be at least that high. Preserve already-shipped declarations unchanged.
Some built-ins also have a reserved delegation floor: use at least
`max(reserved minimum, shipped store schema version + 1)` when introducing one.
The template's number alone is not enough once your app has shipped that version.

Below a delegation floor, codegen would otherwise emit an abstract handler instead
of delegating to `ValenceBuiltins`. Implementing that handler yourself silently
reimplements a built-in. Permissions have no such runtime floor; the permissions
guide uses the template's introduction version 10 together with the additive rule.

`codegen` now refuses that outright and names the number to use. Four groups carry a floor:

| Names | Reserved `since` |
|---|---|
| `link.initial` | **9** |
| `notify.*` and `badge.*` | **11** |
| `push.*` | **12** |
| `share.image` | **14** |
| everything else in the table above | none — any `since` delegates |

The floors exist because those names were in use as app-owned methods before the built-ins existed, and a
method of your own under one of them is still preserved. The **signature** is what tells the two apart: a
declaration below the floor carrying the built-in's own params and return is a renumbered copy of the
template, and that is what is refused. One with a different signature — a `push.token` that took a
provider, a reminder method from before schema 11 — keeps its abstract handler exactly as before. A name
your recorded store build already shipped is let through whatever its shape. The return counts as part of
the signature, so a built-in that takes no params at all, like `notify.pending`, is still told apart from
your own method by what it returns.

A shipped pre-9 `link.initial(): string?` likewise keeps its handler and custom
`link.opened` delivery. Keep the legacy routing adapter; `onLink` expects the
schema-9 `{url, path}` shape. See [migration](/docs/getting-started/migrating-from-0-3/).

### "The package has not shipped this yet" usually means your tooling is old

That same abstract handler has a second cause, and it looks identical. If your vendored
`valence/valence.mjs` is older than the runtime you are reading about, a real built-in is to it just an
unrecognised name that happens to start with `notify.` — so it generates the app-owned shape, says
nothing, and your host stops compiling with `Missing concrete implementation of
'BridgeHandlers.notifyPendingIds'`. That reads as "the package hasn't implemented this", which is the one
conclusion that sends you off to write a native implementation of something the package already has.

`codegen` now warns when a method's **area** is one the package ships built-ins in but the **name** is one
it has never heard of, and `doctor`'s `generated code` row turns to `WARN` with the same sentence:

```
$ npx valence codegen
warning: "notify.pendingIds" is generated as your own method, but "notify." is an area the valence
package ships built-ins in and this CLI has no built-in by that name. If a guide introduced it as a
built-in, your tooling is older than the runtime you are reading about: run "npx create-valence update".
```

One command fixes it:

```bash
npx create-valence update
```

It is a warning and not an error on purpose — an app-owned `notify.daily` from before schema 11 is
supported, and refusing it to catch a stale generator would break the apps that promise was made to. So
if the method really is yours, nothing is wrong; it just stays yours, and your host must implement it.

The same stale-tooling reading applies to a **field**. When a guide introduces a new optional field on a
built-in's return — `SyncStatus.reason`, say — a generator that predates it rejects the type, and the
message used to blame your schema for declaring exactly what the docs told you to. It now names the field
it does not know and the command that fixes it:

```
"sync.status" is implemented by the valence package, so it must return a type with
{pending, lastSyncedAt, offline}, not "SyncStatus". The type's name is yours; its fields are not.
It may also carry "reason": string?. This CLI does not know the field "queuedFor" at all. If a guide
introduced it as a new optional field, your tooling is older than the runtime you are reading about:
run "npx create-valence update" and try again.
```

**Habit worth forming:** run `npx create-valence update` before trusting a `since` for any built-in, and
read the generated `ValenceBuiltins` to confirm the delegation is there rather than an abstract member.

**A built-in may be omitted but not redefined.** An app that never syncs can delete `sync.now` from the
schema, and `ValenceBuiltins` simply will not have it. An app that keeps the name and changes the params
or the return shape would compile and then pass the wrong arguments to the runtime — a bug only a device
would find — so `codegen` refuses it and prints the shape it has to keep:

```
"data.list" is implemented by the valence package, so its params must stay
{"bucket":"string","prefix":"string?","limit":"int?"} … Add a new method under a different name instead.
```

The *name* of a returned type is yours (`Row`, `Entry`, whatever you like); its fields are not.

**A built-in can still grow a field.** Redefining is refused; extending is not. When a runtime release adds
a field to a built-in's return type — `SyncResult.reason` in 0.4 is the first — that field is **optional in
your schema**. Declare it and `codegen` passes it through; leave it out and your old three-field
`SyncResult` keeps generating code that compiles, on the new package, with nothing to change. Adding it to
a type your last `--store` build already recorded counts as additive, so you do not need `--rebaseline`.
Declaring it at the wrong type is still refused.

**A grown field is always nullable**, and that is not an accident. A method has `since` and is gated by
`requires.bridge`; a field on a type has neither. Your host ships in the APK and your page ships in a
bundle, so an OTA release that reads the new field will land on hosts built before it existed, and those
hosts do not send it. `string?` makes that the null check it really is. Drop the check only once the store
build that has the field is the oldest one you support.

**A built-in can grow a *param* the same way.** `data.list` gained `after` in version 5, the key cursor
that makes a bucket larger than 500 rows readable ([how to page](/docs/guides/data-and-sync/#reading-a-bucket-bigger-than-500-rows)).
Declare it and the delegation passes it; leave it out and your old three-param `data.list` keeps
generating code that compiles. It is additive against a method your last `--store` build recorded, so no
`--rebaseline`. The same narrow rules apply: that param, at that exact type, on that exact built-in — a
different name, a non-nullable type, the same param on `data.count`, or a change to `since` are all
refused. Your *own* methods may not grow a param once a store build has recorded them; add `mine.list.v2`.

:::caution[`has()` gates names, not params]
A grown param lives on a method that already existed, so `has('data.list')` is true on a host that will
reject `after` with `E_PARAMS`. Gate on the **sibling** that shipped in the same version —
`has('data.count')` for `after`. A built-in that grows a param always ships alongside a method or an
event at that version, precisely so that there is a name to gate on — and **`codegen` refuses the param
without its sibling**, because the sibling *is* the gate. Declare `after` and leave out `data.count` and
`has('data.count')` is false on every host you will ever ship, including the ones that accept the
cursor, so a page following this advice never pages at all.

**Not on `app.info().bridge`.** That is your app's *own* schema `version`, which you number yourself —
not Valence's built-in version. An app whose own schema had reached version 6 reports `bridge: 6` while its host
still rejects `after`, so `app.info().bridge >= 5` is true exactly where it must be false.
:::

### Type language

`string | int | num | bool | json | void | <TypeName>`

- A `[]` suffix means a list, and a `?` suffix means nullable. `json[]?` is a nullable list.
- `json` allows any JSON value, including null. On the TypeScript side it generates `Json`, which is an index signature, and a TS `interface` has no implicit index signature — so the obvious `export interface Snapshot { … }` will not pass to a `json` field, with the opaque "Index signature for type 'string' is missing". Declare the shape as a `type` alias. Better still, give it a named schema type: that generates a strict decoder on both sides.
- `void` is allowed only as a bare return type.
- Method and event names look like `area.action`. Type names start with a capital letter. Field names start with a lowercase letter.

`codegen` rejects names that would break the generated code: Dart reserved words, reserved type names such as `Json`, `String` and `Methods`, and two names that become the same identifier (`dataX.get` and `data.xGet`).

## Generate the code

```sh
node valence/valence.mjs codegen
```

It writes three files:

| File | Contents |
|---|---|
| `<host>/lib/valence/config.g.dart` | `valenceConfig`, a `ValenceConfig` holding the app id, the keyring, the bridge version, the OTA and sync bases, the writable buckets and the data schemas |
| `<host>/lib/valence/bridge.g.dart` | `hostBridgeVersion`, strict decoders, the `BridgeHandlers` interface, `bridgeDispatch`, `BridgeEvents`, and `ValenceBuiltins` — the built-in methods, delegating to the package |
| `<web lib>/bridge.g.ts` | `Methods` and `Events` types, `METHOD_SINCE`, `EVENT_SINCE`, `BRIDGE_VERSION`, `AppShim`, and this app's `call`, `has`, `on`, `ready`, `connect` and `installShim`, bound to `@getvalence/bridge` |

Everything those files *call* comes from the two packages: the decoders and the reply builders from
`package:valence/codegen.dart`, the transport and the message cap from `@getvalence/bridge`. That is why
`bridge.g.dart` is a few hundred lines rather than a thousand, and why a fix to a decoder or to the cap
arrives with `flutter pub upgrade` instead of a regeneration.

**Import from `bridge.g.ts`, not from `@getvalence/bridge`.** The generated file is what binds your
method table, so `call('data.get', { bucket, key })` is checked against *your* schema. Importing the
package directly compiles, and type-checks nothing.

**Never edit generated files.** Run `codegen --check` in CI: it fails when the generated files are stale. It ignores whitespace and trailing-comma changes, so `dart format` is fine, but a changed quote style counts as a difference. Keep generated files out of your formatter's scope.

## Add a native capability

1. Add the method to `bridge.schema.json`, with `since` set to a bumped `version`.
2. Run `node valence/valence.mjs codegen`.
3. Implement the new method on your `AppHandlers` class in `<host>/lib/valence/handlers.dart`. The analyzer names it for you: it is the only thing `ValenceBuiltins` does not already provide.
4. Call it from the web app with `call()`, guarded by `has()` if older hosts are still in use.
5. Ship it as a **store release**, because the host changed.

## Add an event

Events go the other way: the host pushes, the page listens. Adding one works like adding a method, except the host emits it instead of implementing a handler.

1. Add it to `events` in `bridge.schema.json`, with `since` set to a bumped `version`.
2. Run `codegen`. It generates a builder, `BridgeEvents.notifyTapped(...)`, that renders the whole call through `jsonEncode`.
3. Emit it from the host through the runtime, which buffers it if the page is not live yet:

   ```dart
   valence.emit(BridgeEvents.notifyTapped(id: id, route: route));
   ```

4. Subscribe with `on('notify.tapped', ...)` on the web side.

:::caution[Events before the page is live]
`window.__valence` does not exist until the entry page has loaded, so an event emitted before that would be **silently lost** — and the most interesting events arrive exactly then. A notification tap that cold-starts the app fires while the WebView is still loading; so does a connectivity change during startup. **The package queues event scripts and flushes them on `onPageFinished`, and again after every reload**, because an update or a reverted trial reloads the page. Use `valence.emit` and you get that; a raw `controller.runJavaScript` from your own code does not.

For state rather than one-shot notifications, prefer re-deriving over replaying: the built-in `sync.changed` works this way, by comparing each bucket's `max_usn` against the last value the page was told about.
:::

## Evolve the schema safely

The schema is **additive only**. Once a build has gone to the stores, devices in the wild have that exact bridge.

`valence bundle --store` records the shipped schema in `.valence/baseline.json`. From then on, `codegen`:

- refuses to change or remove any method, event or type that a store build shipped;
- refuses to lower `version`;
- requires every new method and event to have `since` above the shipped version, so `has()` stays truthful on old hosts.

To change something, add a new method named `name.v2` with `since = version + 1`, and bump `version`. A plain `--builtin` build for local testing does not record a baseline.

**"Additive" is a wire and store guarantee, not source compatibility.** Old bundles keep working, `has()` degrades gracefully and the stores see a superset — but the new method lands in the generated `BridgeHandlers` abstract interface, so your handlers class and every test double stop compiling until it is implemented:

```
error - Missing concrete implementation of 'BridgeHandlers.dataListV2'
```

That is intentional. The only thing worse than this compile error is a shipped schema with no handler behind it. Bump the schema and write the handler in the same commit, and expect to touch every fake and spy that implements the interface.

**`bundle --store` is also the only thing that writes the baseline,** so it now checks the schema against the recorded one before replacing it and refuses a non-additive change outright. [`--rebaseline`](/docs/reference/cli/#the-baseline-is-the-record-of-what-the-stores-reviewed) is the deliberate way through. Treat `baseline.json` as append-only in review: losing it is undetectable afterwards.

### Retiring a method you no longer call

The additive rule has one gap it used to leave permanently open. A method you invented and later replaced
— say `notify.daily`, superseded by the built-in `notify.schedule` — can never be *removed*: an old bundle
on an old phone is entitled to the method it was built against, and `codegen` says so:

```
valence: methods "notify.daily" shipped in a store build and cannot be removed
```

That refusal is right, and before 0.4 it was the whole story, so the consequences never went away: the
declaration stayed in every future baseline, `BridgeHandlers` kept an abstract member backed by native
Dart that could never run, and the stale-tooling warning above fired on every `codegen`, `bundle` and
`doctor` run for ever — for a method that was deliberately yours. A permanent warning is how a build
output stops being read.

Mark it retired instead:

```json
"notify.daily": { "since": 1, "retired": true, "params": { "hour": "int" }, "returns": "void" }
```

- **Nothing on the wire moves.** The name, its `since`, its params and its return type stay in the schema,
  in the baseline and in `METHOD_SINCE`, so `has('notify.daily')` still answers `true` and no shipped
  bundle sees a different contract — only a different reply.
- **Codegen answers it for you.** The method keeps its place in the `BridgeHandlers` interface, and the
  generated `ValenceBuiltins` implements it with `E_UNSUPPORTED`. **That is what lets you delete your
  handler and the native code behind it**, which was the point.
- **The generated TypeScript labels it.** The method keeps its entry in `Methods` with an `@deprecated`
  tag, which shows in a hover and on an explicit `Methods['notify.daily']` reference. It is **not** a
  warning at a `call('notify.daily', …)` site — the name reaches `call` as a string argument, which
  TypeScript does not count as a reference to the property, and `tsc` never reports deprecations at all.
  So **deleting the page-side calls is a step you take, not one the compiler makes you take.**
- **The stale-tooling warning stops**, because a retirement *is* the deliberate statement that warning is
  asking for.
- **Marking and unmarking are both additive.** `retired` is not part of the shape the guard compares.
  Un-retire it and the abstract member comes back, so the host stops compiling until you implement it
  again — the right failure.
- **You cannot retire what is not yours.** A built-in, a core method (`app.ready`, `app.info`) and a plugin
  method are each refused by name: the first two already work, and a plugin method is answered by its
  native registration.

**Retirement is a claim about bundles, and only you can make it.** `has()` still answers `true`, so a
bundle that *does* still call the method breaks the moment the retiring host ships — its reply turns into
`E_UNSUPPORTED`. The number that decides it is the lowest `requires.bridge` among the bundles a device can
still be served: **every** release you have plus the built-in bundle. `valence doctor` reports it:

```
✓ oldest servable bundle  requires bridge 15 (OTA seq 1793380006); 3 local OTA manifests and the built-in
                          bundle; only releases on this machine are visible, and the published floor is
                          not subtracted because a device that never committed it keeps serving an older
                          bundle. No servable bundle's files reference notify.daily, so retiring it is
                          safe here — a name a bundle assembles at runtime would not be found.
```

**The row answers the question, not just the condition.** The floor alone does not decide a retirement —
what decides it is whether a bundle at or above that line still *calls* the method — so `doctor` searches
every servable bundle's files for the name. If one still references it you get a warning instead:

```
! oldest servable bundle  requires bridge 4 (OTA seq 1793303571); … notify.daily is still referenced by
                          22 servable bundles, newest OTA seq 1793303605 (requires bridge 16), of which 3
                          are at or above the published floor 1793300000: a device on one of those gets
                          E_UNSUPPORTED whatever it has committed. Publish a floor above 1793303605 to
                          bring this to zero.
```

That search has one trap and `doctor` handles it: `codegen` writes a `METHOD_SINCE` table —
`"notify.daily": 1` — into **every** bundle it has ever built, call site or not, so a plain text search
counts bundles that never called the method. The row discounts the declaration table first. What it
cannot do is prove a negative: a method name your page assembles at runtime, or a file that will not
decode as text, is unknown rather than clear, and the row says so instead of telling you it is safe.

**The warning is measured against the floor, so it can be cleared.** This is the half that was missing,
and it mattered: the first version stated the hazard and then refused to use the one lever that ends it,
so an app that retired a method and kept its release history carried the warning for ever. Publishing a
floor above every referencing bundle — the only supported way to make an old bundle unservable — moved
nothing, and the only thing that silenced the row was deleting release manifests out of ,
which trades a warning for your local record of what you signed.

Now the references are split by the floor:

- **No floor published:** warning. Every install can be on any of those bundles, and the row names the
  seq to publish a floor above.
- **Some at or above the floor:** warning, with the count. Those break on every device, so this is the
  part you can act on, and the row names the seq that brings the count to zero.
- **All below the floor:** it passes, and says what is left: the only install still affected is one that
  has never committed that floor, so it is still serving an older bundle — which nothing in your
  checkout can see. 
A row that warns for ever is the problem this feature is fixing, so the warning has to be one you can
end.

Two honest limits come with it. **The [floor](/docs/guides/releasing/) is not subtracted**, because a floor
is a per-install high-water mark raised only when a device *commits* a bundle carrying it — a device whose
last commit predates the raise keeps serving the older bundle, so subtracting it would report a safer
number than the field. And **it only sees the releases in your checkout**: `.valence/dist-ota/` is
gitignored while `.valence/baseline.json` is committed, so if the baseline records a release whose
manifest is missing — a fresh clone, or releases cut in CI — the row warns and names that `seq` rather
than answering from the built-in bundle alone, which carries your newest schema version and would be the
most permissive answer it could give.

## Security

The host treats the web side as untrusted input.

- Every message goes through the generated `bridgeDispatch` with the current nonce and strict decoders. Unknown fields, wrong types and non-JSON input are rejected.
- Scripts sent to the page are built only by the generated helpers, which use `jsonEncode`. Raw strings are never joined into a script.
- `open.external` accepts only `https:`, `mailto:` and `tel:` URLs.
- The `valence.` prefix is reserved. `prefs.get` and `prefs.set` reject `valence.*` keys with `E_DENIED`.
- `data.put` is allowed only on buckets listed in `writable`.

**Those last three live in the `valence` package**, behind the built-in methods, which is the point of
not reimplementing them. A hand-written `prefs.set` that forgets the reserved prefix hands the page the
sync lease; a hand-written `data.put` that forgets `writable` hands it every read-only bucket. Your own
methods are where you still have to think about this: validate at the boundary, and throw `BridgeError`
with a code from `BridgeErrorCode` rather than a bare exception.

The wire format is in the [bridge protocol reference](/docs/reference/bridge-protocol/).

## Existing APIs in 0.4

[Your own backend](/docs/guides/your-backend/) documents `http.request` (since 4; version 3 provides batch reads and sync status), its generated `HttpResponse {status, headers, body}`, and the reference REST sync adapter. Regenerate and ship a store build for the new method and compiled `http.origins` origins; guard calls on older hosts with `has()`. The host attaches the stored auth token, returns redirects without following them, caps request bodies at 64 KiB, decompressed response bodies at compiled http.maxBodyBytes (default 65536, range 1..262144), and headers at 16 KiB, and applies a 20-second deadline (`E_TIMEOUT`; `E_OFFLINE` when the OS reports no network interface, `E_INTERNAL` otherwise, and every size refusal names the observed size and the limit). An authenticated 401 also emits `auth.expired` once per request. There is no cookie jar unless a store build opts one origin into `http.cookieJar`, which lets the host complete a cookie-paired CSRF token (the Django and Rails default POST shape) without the page ever seeing a cookie; without it, a session-cookie API is out of scope for this method. Native HTTP is online RPC; offline records still need SQLite and the sync protocol. Android is tested; iOS is experimental and untested.
## Batch reads, status and partial test handlers

Schema 3 adds `data.getMany` (max 500 input keys) and network-free `sync.status`; guard them with `has()`. `SyncResult.pending` is optional for older hosts. Test doubles can use `class Fake with BridgeHandlersDefaults` and override just the methods under test; all others fail with `E_UNSUPPORTED`. Production handlers extend `ValenceBuiltins`, preserving runtime policy. [Examples and semantics](/docs/guides/offline-tooling/).

Schema 7 adds app.appearance snapshots (darkMode, highContrast, reducedMotion). AppInfo can add fontScale: "num?" while older schemas keep compiling. Subscribe before ready(); [layout and accessibility guide](/docs/guides/accessibility/).

## Task restoration

Schema 8 adds `state.save({json})` and `state.restore()` for a task-local UI blob (65,536 JSON UTF-8 bytes). ValenceApp restores the local path/query/hash after OS process reclamation. Explicit task closure starts fresh; a different bundle seq clears the snapshot. Save promptly and keep durable records in SQLite. iOS is experimental and untested. [Setup and limits](/docs/guides/state-restoration/).

## Link routing

After `connect()`, `onLink()` from the generated client subscribes to `link.opened` and consumes `link.initial`. It routes locally with the History API, or takes your router callback, and returns cleanup. See [deep links](/docs/guides/deep-links/) for store setup and race handling.

## Permissions

The schema-10 permissions group uses the same strict dispatcher and nonce. Guard calls with `has()`, request from an explicit user action, and handle denied, permanentlyDenied, restricted and limited as well as granted. See [Permissions](/docs/guides/permissions/).


## Local reminders

Schema 11 adds built-in local reminders: notify.schedule/cancel/pending/channels.set, notify.permission, consuming notify.initial, notify.tapped/notify.action and best-effort badge.set/clear. Opt in with notifications.enabled, regenerate, install native receivers/icon/desugaring and ship a store build. Exact requests report downgrades honestly; one-shot epoch times need no device timezone lookup. Images are bounded PNG/JPEG bytes; every action opens the UI. iOS is experimental and untested. [Setup and API details](/docs/guides/local-notifications/).

## Remote push

Remote push is opt-in in schema 12: `push.token`, passive/explicit `push.permission`, consuming `push.initial`, `push.received`, `push.tapped` and `push.tokenChanged`. Install the optional `valence_push` package and pass `createFirebasePush()` after Firebase initialization; core-only hosts do not include Firebase. Exact data-only sync hints use the existing native sync without touching OTA state. Android notification images use FCM background display; foreground messages reach the page. **Remote push (FCM) was built and run on Android, end to end. That covers foreground, background, killed-process sync, notification taps and image notifications. Token rotation has not been observed yet. iOS/APNs is experimental and untested.** See [Remote push](/docs/guides/remote-push/) for the required native setup, top-level background callback, images and test checklist.

## Share an image

`share.image` (since 14) accepts exactly one of base64 `bytes` (128 KiB decoded) or active signed bundle `path` (5 MiB), plus optional `fileName` and `caption`, and returns `selected`, `dismissed` or `unavailable`. Guard with `has()` and add it through a store build. Selection does not prove delivery. [Image sharing and legacy custom methods](/docs/guides/image-sharing/).

Schema 15 adds nullable builtins, persisted sync reason and signed pending urgency. [Capability revisions and durable status](/docs/guides/capabilities-and-status/) explains the schema opt-in, older-host fallbacks and scope limits.

## Store-host updates

Revision 17 adds `needsStoreUpdate`, nullable `BundleStatus.requiredBridge` and
`minHost`, and fixed-destination `app.openStore()` (since 17). A signed manifest
`minHost` can require a newer native host and is cached for offline blocking.
Older schemas keep `rejected`; older runtimes cannot be forced. iOS uses the
store-compiled numeric `store.iosAppId` and remains experimental and untested.
See [Forcing an update](/docs/guides/forcing-an-update/) for setup, signed
withdrawal, rollout limits and retained-data behavior.

Revision 18 adds `data.cache({bucket, key, value}) -> void` for disposable REST
responses, behind a compiled bucket grant. List/batch cache rows use `usn: -2`;
`-1` keeps its pending-write meaning. [REST cache contract](/docs/guides/rest-cache/).

Revision 19 adds [`bundle.check` and `bundle.checked`](/docs/guides/bundle-checks/): request discovery explicitly, and re-read `bundle.status` after every completed check, including `needsStoreUpdate`. `bundle.updateReady` remains limited to bundles that become pending. Refresh tooling, declare the new names, regenerate and rebuild the host to opt in.
