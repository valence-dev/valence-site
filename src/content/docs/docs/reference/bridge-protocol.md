---
title: Bridge protocol
description: The wire format between your web app and the Valence host, with the JavaScript channel, replies, events, the nonce check and every error code.
sidebar:
  order: 5
---

Native [plugins](/docs/guides/plugins/) use this same wire protocol. The generated
dispatcher checks the nonce and parameters before invoking a registered plugin;
an unlisted method is `E_UNKNOWN`, a missing plugin is `E_UNSUPPORTED`, and a
malformed typed result fails decoding with `E_PARAMS`. The built-in `open.external`
uses this API while preserving its existing scheme restrictions.

You normally never touch this format. `@getvalence/bridge` and the `valence` package speak it for you, through the code `valence codegen` generates. It is documented so you can audit the trust boundary or write a host in another runtime.

## Messages

| Direction | Mechanism | Payload |
|---|---|---|
| JS to host | `window.Valence.postMessage(str)`, a `JavaScriptChannel` named `Valence` | `{"id": n, "n": "<nonce>", "m": "data.get", "p": {…}}` |
| Host to JS (reply) | `runJavaScript` of `window.__valence&&window.__valence.r(<json>)` | `{"id": n, "ok": true, "v": …}` or `{"id": n, "ok": false, "e": {"code", "message"}}` |
| Host to JS (event) | `runJavaScript` of `window.__valence&&window.__valence.e("<name>",<json>)` | The event payload |

`id` is a number chosen by the page to match a reply to its call. `n` is the per-launch nonce. `m` is the method name and `p` its parameters.

## The nonce

The host's local server writes `<meta name="valence-nonce" content="…">` into the entry page, and the client sends that value with every message. `bridgeDispatch` rejects any message without the current nonce with `E_DENIED`. A page served by anything other than the app's own server, such as another app that grabbed the port, never receives the nonce and so never gets bridge access.

## Error codes

The set is closed. Add to it in the spec rather than inventing one per app — otherwise four native capabilities produce four conventions and a typed bridge stops being uniform.

| Code | Meaning |
|---|---|
| `E_UNKNOWN` | The method is not in the generated table. |
| `E_PARAMS` | The parameters failed strict decoding. |
| `E_UNSUPPORTED` | The host's bridge is older than the method's `since`, or the method is not available on the web. |
| `E_DENIED` | A bad nonce, a write to a bucket that is not writable, a reserved `valence.` key, or a disallowed URL scheme. |
| `E_CANCELLED` | The user backed out of native UI. |
| `E_TOO_LARGE` | The message is over the cap below. |
| `E_PENDING` | The call would have discarded local writes the server has not acknowledged. Only `auth.setToken` throws it, on an [account switch](/docs/guides/accounts/). Nothing changed. |
| `E_OFFLINE` | The OS reports no network interface, so the call was never going to reach anything. Only [`http.request`](/docs/guides/your-backend/) throws it. Not reachability: a captive portal or a server that is down is `E_INTERNAL`. |
| `E_TIMEOUT` | A host-side deadline passed — today only `http.request`'s 20 seconds. |
| `E_INTERNAL` | An unexpected failure inside the host. |

**`E_CANCELLED` is worth a note,** because it is the most common outcome of every picker, camera, share sheet and biometric prompt. Cancellation is not an error, not a denial and not a fault, and the built-in methods only dodge the question because none of them opens modal native UI. Throw it **only when the success type cannot express absence** — prefer a nullable return (`Media?`) where the type can say "nothing", and reserve the code for a non-nullable one.

## Message size

**Messages are capped at 256 KB of UTF-8 in each direction,** re-exported from your `bridge.g.ts` as `MAX_MESSAGE_BYTES`.

On Android a message travels through Binder, whose transaction buffer is about 1 MB and is shared across the whole process. Overrunning it kills the WebView, with no reply and no error either side can catch.

**Inbound**, `@getvalence/bridge` refuses before `postMessage`, because that is the only point where a promise still exists to reject with `E_TOO_LARGE`. It measures encoded bytes, not string length: a 100,000-character Japanese note is ~300 KB of UTF-8 and only ~100,000 UTF-16 code units, so a length check waves it through. This check is **cooperative, not a control** — any page can call `window.Valence.postMessage` directly — so treat it as a usability guard. A host that also caps inbound size has to read the `id` before rejecting, or the page's promise never settles: the client has no per-call timeout.

**Outbound is the half that bites.** The generated dispatcher caps the reply, which it can do because it still holds the `id`, and returns `E_TOO_LARGE` instead of sending it. Without that cap one large reply kills the WebView — and if that happens while a trial bundle is on screen, the ready timer times out, the next launch spends the second strike, and a **healthy** bundle lands in `bad`, which is final. A release rolled back for ever with no crash log is the worst outcome in the system, and an unbounded reply is a way to reach it.

So **`data.list`'s `limit` has a default of 100 and a hard maximum of 500**, clamped by the host rather than trusted from the page. `data.list({ bucket })` over a few thousand rows is precisely that failure.

**`after` is what makes that cap survivable.** Pass the last key of the previous page and the scan resumes strictly after it, so a bucket of any size has a complete read; `key` is the leading column of the primary key, so it stays an index range scan, and paging by key rather than by offset means a concurrent sync cannot shift rows across a page boundary. A cursor key deleted between pages still resumes in the right place. **`data.count(bucket, prefix?)`** reports how many live rows there are without reading any of them. Both arrived in version 5 — see [reading a bucket bigger than 500 rows](/docs/guides/data-and-sync/#reading-a-bucket-bigger-than-500-rows), including why `has('data.list')` cannot gate `after`.

## State the host answers for

Three of the built-ins return state rather than doing work, and neither of the two added in version 6 starts a network request — so a page may poll them.

| Method | Returns | Notes |
|---|---|---|
| `app.state` | `AppState { lifecycle, online }` | The current values of `app.lifecycle` and `app.online`. Since 6 |
| `bundle.status` | `BundleStatus { serving, pending, trial, reason, offered, checkedAt }` | Why the last update check ended as it did. Since 6 |
| `sync.status` | `SyncStatus { pending, lastSyncedAt, offline }` | Outbox depth and the last attempt. Since 3 |

`BundleStatus.reason` is a closed set, like the error codes above: `idle`, `unconfigured`, `uptodate`, `rollout`, `bad`, `offline`, `rejected`, `needsStoreUpdate` (revision 17), `toobig`, `waitingForData`, `busy`, `ready`. A page must treat a value it does not recognise as "no update right now" rather than an error, because a newer host can return one that did not exist when the bundle was built. [Lifecycle, connectivity and updates](/docs/guides/lifecycle/) maps each value to the sentence to show.

**Large byte payloads stay outside the bridge.** The bounded exception is [image sharing](/docs/guides/image-sharing/): at most 128 KiB of inline PNG/JPEG bytes or an active signed bundle image key. There is no blob, no file handle and no shared scratch directory, and base64 adds a third again on top of whatever you are sending. Native bytes reach the page over the local server's reserved `/_host/` prefix — see [returning a file to the page](/docs/guides/host/#returning-a-file-to-the-page). Outside that bounded exception, bytes going the other way are regenerated host-side from parameters: the page says what to draw, and the host draws it. There is deliberately no inbound HTTP path, because nothing authenticates HTTP and the port is not a secret.

If a host method does take bytes, validate in this order, because the page is untrusted and a share method is otherwise a way to write attacker-chosen bytes to disk under an attacker-chosen name:

1. cap the **encoded** length before decoding;
2. decode;
3. check the magic bytes against the type the method claims;
4. require the file name to be a plain leaf matching an explicit pattern;
5. write into a scratch directory the host wipes before each use.

## The host is a trust boundary

- Every message goes through the generated `bridgeDispatch` with strict decoders. Unknown fields, wrong types and non-JSON input are all rejected, and `bridgeDispatch` never throws.
- Scripts sent to the page are built only by generated helpers that use `jsonEncode`. Raw strings are never concatenated into a script.
- **Awkward characters round-trip, but not by escaping them.** `jsonEncode` emits a raw U+2028 (line separator) inside the string literal it builds, and that is safe because **ES2019 made U+2028 and U+2029 legal inside string literals**. The guarantee is therefore a floor on the WebView's JavaScript engine, not an escaping step: iOS 13+ / WKWebView and Chrome 66+ / Android System WebView all qualify, which is well below the versions `webview_flutter` needs anyway. Audit the payload as round-tripping, not as escaped.
- `open.external` accepts only `https:`, `mailto:` and `tel:` URLs. It rejects `javascript:` and `file:`.
- The `valence.` prefix is reserved for the host. `prefs.get`, `prefs.set`, `secure.get`, `secure.set` and `secure.delete` all reject `valence.*` keys. That is also what makes the stored bearer token unreadable by the page: it lives at `valence.auth.token`, so `secure.get` refuses it. See [Login and secrets](/docs/guides/auth/).

## Events

Events travel from the host to the page. The built-in ones:

| Event | Payload | When |
|---|---|---|
| `sync.changed` | `{ "buckets": string[] }` | A sync moved one or more buckets |
| `bundle.updateReady` | `{ "seq": int }` | A verified bundle became pending. Every pending bundle, not only an `urgent` one; emitting it is not applying it |
| `sync.done` | `{ "result": SyncResult }` | Every completed sync run, `changed: 0` included. Since 6 |
| `app.resumed` | `{}` | The app returned to the foreground |
| `app.lifecycle` | `{ "state": "foreground" \| "background" \| "inactive" \| "detached" }` | The app changed lifecycle state. Since 6 |
| `app.online` | `{ "online": bool }` | The OS reported a change in network interfaces — not reachability. Since 6 |
| `auth.expired` | `{}` | A sync request or native HTTP request carrying the bearer token came back 401. Once per sync run or HTTP request |

Background syncs cannot reach the WebView, so on resume the host compares each bucket's `max_usn` with the last value it sent and emits `sync.changed` for the ones that moved.

**`sync.changed` and `sync.done` are both needed, and they are ordered.** `sync.changed` names the buckets that moved, so it is what a refetch listens to; it says nothing when a run moved nothing, and most runs move nothing. `sync.done` carries the whole result after every run — including the push a `data.put` fires, and the ones blocked by another sync (`busy`) or rejected with a 401 (`unauthorized`) — which is what a freshness line needs. The host emits `sync.changed` first so the data is refetched before the page is told the run finished. The periodic **background** run is the exception and cannot emit either: it has no WebView to reach, so read `sync.status()` on mount rather than assuming nothing synced while you were away.

**`app.lifecycle` emits only changes, and the four states are the host's, not the platform's.** Flutter's `hidden` and `paused` are both `background`: Android delivers both for one backgrounding, and a page counting events would count two. `inactive` is the transient state behind a notification shade or a permission dialog and is *not* backgrounded. `detached` is reported for completeness and usually never arrives, because the engine is tearing down and there may be no WebView left to run the script — persist on `background`, which is the last state with a live page. `app.resumed` still fires and is unchanged.

**`app.lifecycle` and `app.online` are also the only events that are not buffered.** Every other event queues until the entry page has loaded and flushes on `onPageFinished`; these two are state, so a change with no page to receive it is dropped and the page that loads next calls `app.state()`. The host records the change either way.

A schema that declares `sync.done` must also declare the `SyncResult` type. See [Lifecycle, connectivity and updates](/docs/guides/lifecycle/).

See the [bridge guide](/docs/guides/bridge/) for how to define your own methods and events.

## Existing APIs in 0.4

[Your own backend](/docs/guides/your-backend/) documents `http.request` (since 4; version 3 provides batch reads and sync status), its generated `HttpResponse {status, headers, body}`, and the reference REST sync adapter. Regenerate and ship a store build for the new method and compiled `http.origins` origins; guard calls on older hosts with `has()`. The host attaches the stored auth token, returns redirects without following them, caps request bodies at 64 KiB, decompressed response bodies at compiled http.maxBodyBytes (default 65536, range 1..262144), and headers at 16 KiB, and applies a 20-second deadline. An authenticated 401 also emits `auth.expired` once per request. Native HTTP is online RPC. Revision-18 [REST caching](/docs/guides/rest-cache/) keeps selected responses offline through disposable SQLite overlays; server-managed datasets and queued writes still use the sync protocol. Android is tested; iOS is experimental and untested.

## System appearance (contracts §4.7)

At since 7, app.appearance carries {darkMode: bool, highContrast: bool, reducedMotion: bool}. An initial event follows document load; changes follow OS preferences, including on resume. AppInfo may add fontScale: num?; old hosts omit it. The host publishes --valence-inset-top/right/bottom/left CSS variables independently of events. See [Safe areas and accessibility](/docs/guides/accessibility/).

## Task restoration

Schema 8 adds `state.save({json})` and `state.restore()` for a task-local UI blob (65,536 JSON UTF-8 bytes). ValenceApp restores the local path/query/hash after OS process reclamation. Explicit task closure starts fresh; a different bundle seq clears the snapshot. Save promptly and keep durable records in SQLite. iOS is experimental and untested. [Setup and limits](/docs/guides/state-restoration/).

## Link messages (schema 9)

`link.initial {}` returns `Link?`, where `Link` has `url:string` and `path:string`. It consumes the latest accepted pending startup link once. Afterwards `link.opened {url,path}` reports live intents. The nonce and strict generated decoding apply unchanged. See [deep links](/docs/guides/deep-links/).

## Permissions (since 10)

`permissions.check({kind})` and `permissions.request({kind})` return a status string. `permissions.openSettings()` returns a boolean. `permissions.changed` carries `{ permissions: {kind: string, status: string}[] }`. Unconfigured kinds fail before native access; requests require a foreground attached host. Full status semantics and native setup: [Permissions](/docs/guides/permissions/).


## Local reminders

Schema 11 adds built-in local reminders: notify.schedule/cancel/pending/channels.set, notify.permission, consuming notify.initial, notify.tapped/notify.action and best-effort badge.set/clear. Opt in with notifications.enabled, regenerate, install native receivers/icon/desugaring and ship a store build. Exact requests report downgrades honestly; one-shot epoch times need no device timezone lookup. Images are bounded PNG/JPEG bytes; every action opens the UI. iOS is experimental and untested. [Setup and API details](/docs/guides/local-notifications/).

## Push records

Remote push is opt-in in schema 12: `push.token`, passive/explicit `push.permission`, consuming `push.initial`, `push.received`, `push.tapped` and `push.tokenChanged`. Install the optional `valence_push` package and pass `createFirebasePush()` after Firebase initialization; core-only hosts do not include Firebase. Exact data-only sync hints use the existing native sync without touching OTA state. Android notification images use FCM background display; foreground messages reach the page. **Remote push (FCM) was built and run on Android, end to end. That covers foreground, background, killed-process sync, notification taps and image notifications. Token rotation has not been observed yet. iOS/APNs is experimental and untested.** See [Remote push](/docs/guides/remote-push/) for the required native setup, top-level background callback, images and test checklist.

Host-to-page push events are capped at 256 KiB including script escaping. Successful and error replies count Unicode separator escapes before enforcing their JSON byte cap. An oversized error returns E_TOO_LARGE with a finite numeric correlation id, or null for an invalid/oversized id.

## Image sharing (contracts §4.11)

Schema 14 adds `share.image({bytes?: string, path?: string, fileName?: string, caption?: string}): string`. Exactly one source is required. Inline data is canonical padded base64 up to 128 KiB decoded; active-manifest PNG/JPEG files are capped at 5 MiB and rehashed before sharing a copy. The envelope remains capped at 256 KiB. Captions are capped at 4096 UTF-8 bytes; names must be plain leaves with a matching PNG/JPEG extension. Unsafe/off-bundle paths and concurrent calls are denied. Returns `selected`, `dismissed`, or `unavailable`, never a delivery receipt. Pre-14 custom declarations retain their handlers. [Full contract and error cases](/docs/guides/image-sharing/). iOS is experimental and untested.

Schema 15 adds nullable builtins, persisted sync reason and signed pending urgency. [Capability revisions and durable status](/docs/guides/capabilities-and-status/) explains the schema opt-in, older-host fallbacks and scope limits.

## Store-host updates

Revision 17 adds `needsStoreUpdate`, nullable `BundleStatus.requiredBridge` and
`minHost`, and fixed-destination `app.openStore()` (since 17). A signed manifest
`minHost` can require a newer native host and is cached for offline blocking.
Older schemas keep `rejected`; older runtimes cannot be forced. iOS uses the
store-compiled numeric `store.iosAppId` and remains experimental and untested.
See [Forcing an update](/docs/guides/forcing-an-update/) for setup, signed
withdrawal, rollout limits and retained-data behavior.
