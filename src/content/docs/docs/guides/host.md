---
title: Flutter host guide
description: What the Valence Flutter host does, how the local server and navigation lock work, and the Android and iOS setup it needs.
sidebar:
  order: 3
---

The host is the native half of a Valence app. `/valence init` generates it from the spec, and it goes through store review. It rarely changes, because everything the user sees lives in the web bundle.

:::note
Valence is in beta at version 0.3 and is skill-first: the Flutter runtime is written into your app against the spec and its test matrix. The plan is to extract it into a `valence` pub package once a first production app has proven it.
:::

:::caution[Android today, iOS experimental]
Everything in Valence has been built and run on **Android** — real devices and emulators. The **iOS** paths are specified and implemented but **nobody has run them**, because there is no Apple hardware on the machines Valence is developed and tested on. Keep them; just don't plan around them being proven. If you ship to iOS first, you are the first, and the host tests and [§8 test matrix](/docs/reference/spec/) are what you have.
:::


## What the host does

| File in `lib/valence/` | Job |
|---|---|
| `server.dart` | A loopback HTTP server on `127.0.0.1` that serves the active bundle, with the per-launch nonce and the CSP header |
| `updater.dart` | Fetches the pointer and manifest, verifies in the canonical order, downloads changed files, runs the trial and rollback state machine |
| `store.dart` | SQLite: `kv`, `bucket`, `outbox` and `prefs`, with the seed import |
| `sync.dart` | Incremental pull, local-first push, and the sync lease |
| `bridge.dart` | Implements the generated `BridgeHandlers` and passes the server's nonce to `bridgeDispatch` |
| `host.dart` | The WebView widget, the navigation lock, the foreground-only ready timer, and the WebView log capture below |
| `bridge.g.dart`, `config.g.dart` | Generated. Never edited. |

The host depends on `webview_flutter`, `sqflite`, `path_provider`, `cryptography`, `crypto`, `http`, `url_launcher`, `connectivity_plus` and `workmanager`. `crypto` is there for `sha256.convert(bytes)` in the download-and-verify loop: `cryptography` only offers an async `hash()`, which is awkward inside the per-file check.

### Capture the WebView's logs

Three lines in `host.dart`, and they are the difference between a five-minute fix and an evening. Without them a JavaScript error during your bundle's own bootstrap produces **nothing**: no log, no `onWebResourceError`, just a dark rectangle, while the host is doing its job correctly.

```dart
controller
  ..setOnConsoleMessage((m) => log('valence/console: [${m.level.name}] ${m.message}'))
  ..setNavigationDelegate(NavigationDelegate(
    onPageStarted: (url) => log('valence/page started $url'),
    onPageFinished: (url) => log('valence/page finished $url'),
    onHttpError: (e) => log('valence/http ${e.response?.statusCode} $e'),
    // ... the navigation lock below
  ));
```

This is the first thing to check when a bundle never commits: a throw at startup is the most common cause, and it is invisible until the host forwards it.

**Log every bridge error the host returns, too.** `bridgeDispatch` never throws — it turns a handler exception into an error reply, your `await call(...)` rejects inside an effect nobody awaited, and the failure reaches neither a log nor a screen. A handler that throws on every single call then looks exactly like one that works: the UI says the reminder is set, and no alarm exists. One line at the dispatch site, in debug builds at least.

## The local server

The WebView loads `http://127.0.0.1:<port>/`. Serving from a local HTTP origin works with the ES modules and preloads that modern web builds emit, which `file://` does not allow in Android WebView.

- **Port.** `fnv1a32(appId + ":" + installId) % 20000 + 10000`, saved in the state file. The range avoids operating-system ephemeral ports. The port is not a secret; the nonce is what protects the bridge.
- **Bind failure.** If the saved port cannot be bound, the host picks a random free port **in the same 10000 to 30000 range** — retry a random pick, never `bind(port: 0)`, which hands back an operating-system ephemeral port and lands exactly in the range the derived port exists to avoid — then saves it and loads from that. It never loads a page from a port it does not own. Web storage for that origin is lost, which is acceptable because durable data lives in SQLite.
- **Swapping bundles restarts the server.** Applying an update and reverting a failed trial both change which manifest the server maps paths through, so **close the old server before binding again**, or the host collides with its own listening socket, moves to a new port and rotates the nonce in the middle of a fallback.
- **Nonce.** A 128-bit random value, created whenever the server binds a new port. The server inserts `<meta name="valence-nonce">` into the entry page, and `bridgeDispatch` rejects any message without it.
- **Serving.** GET and HEAD only, any other method 405. **Normalise the path once before choosing a branch:** percent-decode it, then reject with 400 any path containing an empty, `.` or `..` segment. Then three branches **in this order**:
  1. **`/_host/…`** — a reserved prefix for anything the host itself serves to the page. Matched *before* the manifest.
  2. **A bundle file** — the path is mapped to a file hash through the active manifest.
  3. **The SPA fallback** — a path with no file extension gets the entry file, so single-page routing works. Anything else is a 404.

  **The order matters, because the fallback is broad.** It answers any extensionless path, so a host route placed after the manifest lookup gets swallowed: ask for a photo id the host does not know and you get **HTTP 200 with your entry page's HTML**. An `<img>` draws a blank square, a `fetch` tries to parse HTML as JSON, and nothing is logged on either side. Keeping host routes under `/_host/` and matching them first is what makes an unknown one a 404 you can act on — and the normalisation step is what stops `//_host/<id>` skipping branch 1 and landing in the fallback anyway, which a URL join in your own page produces by accident. `valence bundle` and `valence verify` both refuse a bundle that ships a file under `_host/`, so the prefix can never collide with your web build.
- **Build so the entry page references assets from the origin root.** Because the fallback serves the entry page at any depth, a relative asset URL in that page resolves against the request path instead of the origin root. With Vite's `base: './'` the page asks for `./assets/app.js`; served as the fallback for `/profiles/p-1`, the WebView resolves that to `/profiles/assets/app.js`, which has a file extension and so is a genuine 404. The page never runs, so nothing in it can tell you. A cold start always loads `/`, so this only shows up on a reload, a back gesture onto a nested route, or an iOS resume after the socket was reclaimed — a blank screen with no error. Use `base: '/'` in Vite; in SvelteKit it is the setting that controls *relative* asset paths rather than the deployment subpath, so check your version's docs. `valence bundle` warns if it spots one.
- **Verify a file from the content-addressed store the first time you serve it.** Check 7 hashes each file at download time, and nothing re-hashes the store on launch, so a file that rots on disk afterwards would be served corrupt for ever. Verify size and sha256 on first serve for the active manifest and cache that result for the manifest's lifetime; on a mismatch, delete the file and answer 500, and the next update check re-downloads it as missing. A size comparison is not a substitute — a corruption that preserves length is exactly what a hash is for.
- **Headers.** The entry page gets `Cache-Control: no-store` and `Content-Security-Policy` from the signed manifest. Other files get `Cache-Control: public, max-age=31536000, immutable`. Every response has `X-Content-Type-Options: nosniff`.

### Resume

iOS can reclaim listening sockets while the app is suspended. On resume the host probes the server and rebinds the same port. If that works, the nonce is kept and the page keeps working. If it fails, the host rotates the port and the nonce and reloads the page, so an old page never runs against a port the host no longer owns.

### Returning a file to the page

The bridge carries JSON strings only, so the local server is the only route from native bytes to the WebView — a photo from the camera, a generated PDF, a downloaded attachment. Serve them under `/_host/`, and get four things right, because each has a wrong answer that fails silently or dangerously:

- **The host mints the id, never the page.** 24 hex characters or similar, validated on the way back in against the same pattern that produced it. Never join a web-supplied path to a directory: `/_host/media/..%2Fsecret`, a short id and an upper-case id should all 404.
- **Hand the page a relative URL.** The port changes when a bind fails or a resume cannot reclaim the socket, and these ids end up in durable SQLite rows, so an absolute `http://127.0.0.1:<port>/…` stored against a row is dead after the next rebind and stays dead.
- **These bytes are not yours, so they must never be a document.** This branch serves whatever a camera, a download or a remote server produced, on the same origin as your bundle. Send `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; sandbox`, and take the `Content-Type` from an **allow-list of non-scriptable types** — never `text/html`, `application/xhtml+xml` or `image/svg+xml`. Without all three, `location.href = '/_host/dl/<id>'` loads attacker-supplied markup same-origin with no CSP at all; a JavaScript channel is injected per WebView, not per document, so that page can `fetch('/')`, read the nonce out of the entry page's `<meta>` tag, and use the whole bridge.
- **Keep `/_host/` out of the navigation allow-list.** Lock the main frame to the entry path and your bundle's own routes, not to the whole loopback origin. These URLs are for subresources.

Cache it with `private, max-age=31536000, immutable` — the id is content-addressed by construction.

There is deliberately no way in. The server is GET and HEAD only, the nonce is checked by `bridgeDispatch` and never on HTTP, and the port is not a secret, so a `PUT /_host/…` would let any app on the device write into your app's private storage unauthenticated. Bytes going outward are regenerated host-side from parameters: the page says what to draw, and the host draws it.

### The Android back gesture

A `Scaffold` holding a `WebViewWidget` has one route, so the system back gesture pops it and **closes the app** from any sub-screen. It is the most common complaint about WebView apps on Android and the first thing a Play reviewer tries. Ask the WebView first:

```dart
PopScope(
  canPop: false,
  onPopInvokedWithResult: (didPop, _) async {
    if (await controller.canGoBack()) {
      await controller.goBack();
    } else {
      await SystemNavigator.pop();
    }
  },
  child: Scaffold(body: WebViewWidget(controller: controller)),
)
```

Two things worth knowing. `onNavigationRequest` never fires for `history.pushState`, so the navigation lock gives you no hint that the page has history at all — your web app needs real History API routes for there to be anything to go back to. And going back is safe against a reverted trial: every entry is a same-origin loopback path answered from the *currently served* manifest, so the URL survives and the bytes behind it are always whatever is live.

## The navigation lock

- The main frame is locked to `http://127.0.0.1:<port>/`. Other URLs open externally through `url_launcher`.
- **No off-origin subframes.** A JavaScript channel cannot tell which frame sent a message, so embeds such as video and payments open externally or in a separate WebView that has no channel.

## Platform setup

**Android**

- A network security config that permits cleartext traffic to `127.0.0.1` only (`res/xml/network_security_config.xml`).
- `dataExtractionRules` and `fullBackupContent` that exclude the `valence/` directory from backups.

**iOS**

- The App Transport Security loopback setting. Never `NSAllowsArbitraryLoads`.
- `isExcludedFromBackup` on the `valence/` directory.

Excluding `valence/` from backups means a restored device starts clean from the built-in bundle, with a new install id. That avoids a cloned rollout cohort and a stale trial. The SQLite database lives outside `valence/` and is backed up, because it holds user data.

## Native value

Apple rejects apps that are only a repackaged website (guideline 4.2). Ship at least **two** of these in the host before the first store submission:

| Item | Package (pin) | Native setup Valence does not generate |
|---|---|---|
| an offline-first cold start | — | none; the built-in bundle and the seed are it |
| local notifications driven by synced data | `flutter_local_notifications` + `connectivity_plus`, resolved **together** | requesting `POST_NOTIFICATIONS` at runtime, `RECEIVE_BOOT_COMPLETED` and the plugin's three receivers, core library desugaring, a notification channel created at init, and the timezone setup in [local notifications on Android](#local-notifications-on-android) |
| a home-screen widget fed by a snapshot | `home_widget` **0.10.0** (`^0.8.x` fails the Android build inside the plugin's own Kotlin) | an `AppWidgetProvider`, a layout, an `appwidget-provider` XML and a manifest receiver on Android; a widget extension and an App Group on iOS. See [the home-screen widget](#the-home-screen-widget) |
| native share and haptics | `share_plus`, plus Flutter's own `HapticFeedback` | none for text; an image is **not** sent across the bridge — the page says what to draw and the host draws it, see [message size](/docs/reference/bridge-protocol/#message-size) |
| a biometric lock | `local_auth` | `MainActivity` must extend **`FlutterFragmentActivity`**, not `FlutterActivity`, or every `authenticate()` throws `PlatformException(no_fragment_activity)` |

**Read that third column.** This is a list of capabilities that need native work, not a list of things that work out of the box. Every row but the first fails on a real device while your project builds clean, `dart analyze --fatal-infos` passes, the host tests pass and `doctor` is green — the failure is in native configuration, which none of those look at. `flutter create` also rewrites `MainActivity`, so leave a comment on the `FlutterFragmentActivity` line saying why it is there.

**Resolve these packages together, not one at a time.** Independently valid constraints do not compose: at the versions seen on 2026-10-17, `connectivity_plus` wanted `dbus ^0.8.0` through `nm` while `flutter_local_notifications` wanted `dbus ^0.7.8` through its Linux implementation — so `pub get` refused outright, over two **Linux-only** transitive dependencies, in an Android build that compiles neither. Valence asks for `connectivity_plus` for the "connectivity came back" sync trigger, so an app that adds notifications has to resolve the pair and pin whichever one gives way.

**A capability whose success is asynchronous should report what the host knows, not `ok`.** `notify.schedule` is the trap: on Android 13+ without `SCHEDULE_EXACT_ALARM` or `USE_EXACT_ALARM` the alarm is quietly downgraded or refused, so the bridge call succeeds in a few hundred milliseconds, `notify.pending` lists the reminder, the receiver even registers — and it arrives late or never. Return `exact` / `inexact` / `blocked` from `AlarmManager.canScheduleExactAlarms()` and put it on the permission type so your UI can say so. Google Play restricts `USE_EXACT_ALARM` to apps whose core function is alarms or calendars, so a reminder app either justifies it in review or accepts inexact delivery.

**Every bridge method that sets durable native state needs a matching read.** The page is the only owner of "a reminder is set at 06:00" or "the widget says 6 of 7", it keeps that in a pref it writes non-atomically, and without a read-back it cannot check what it actually armed. One app sat with a card reading 12:00 PM and six alarms at 06:00 and had no way to tell.

**A bridge method that throws is invisible to everybody.** `bridgeDispatch` turns it into an error reply, the page's `await call(...)` rejects inside an effect nobody awaited, and nothing reaches a log or a screen. [Log every bridge error the host returns](#capture-the-webviews-logs), at least in debug builds. Without that line, the timezone bug below costs an afternoon instead of one log line.

On iOS, never put the SQLite file in a shared container: the system kills an app that suspends while holding a lock on a shared file. Write a small JSON snapshot into the App Group container for the widget instead.

### Local notifications on Android

Everything here is silent when it is wrong. The call succeeds, the UI says "Set", and nothing is ever delivered.

- **Build setup.** `flutter_local_notifications` fails the build with "requires core library desugaring to be enabled" until `android/app/build.gradle.kts` sets `isCoreLibraryDesugaringEnabled = true` and adds `coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.4")`. A 1.x desugar library fails the same build. The wizard writes neither line.
- **Declare `RECEIVE_BOOT_COMPLETED` and the plugin's three receivers** — `ScheduledNotificationReceiver`, `ScheduledNotificationBootReceiver` with the boot intent filter, and `ActionBroadcastReceiver` — in your own manifest. **Android cancels every alarm at shutdown**, and the only re-arm triggers this architecture gives you are a UI start and a `sync.changed`, while the user opens the app *because* a reminder arrived. So without these, one overnight reboot ends the schedule and nothing ever rebuilds it.
- **Permission.** Android 13+ needs `POST_NOTIFICATIONS`, and the plugin already *declares* it — so your job is to **request it at init and report the result** (`requestNotificationsPermission()`). A denied permission is otherwise indistinguishable from a working one: you schedule into a void on every modern device, with no error anywhere.
- **Create the channel at init, not on first post.** Android silently drops a notification whose channel does not exist, and the plugin only creates the channel when a notification is *shown* — so if posting is what is broken, the channel never exists and never will.
- **Delivery is best effort.** `SCHEDULE_EXACT_ALARM` is **not pre-granted to a fresh install** of an app targeting API 33 or later, even when the manifest declares it — and a backup-and-restore onto Android 14 takes it away from an app that had it (`logcat` says the package "lost permission to set exact alarms"). The plugin then records `inexactAllowWhileIdle`, and the alarm can sit minutes past its due time, still pending. `USE_EXACT_ALARM` is the one granted automatically, and Play restricts it to alarm-clock and calendar apps. A morning reminder does not need to be exact: prefer `inexactAllowWhileIdle` and report the mode you got, so the UI can say "Android may deliver this late" instead of lying.
- **Set `tz.local` from the device's real zone, and schedule wall-clock times, not instants.** The plugin re-derives every stored notification against `tz.local` whenever the clock, the timezone or the device changes. Scheduling an absolute instant (`tz.TZDateTime.from(utc, tz.UTC)`) passes every unit test and then **deletes every scheduled alarm** on the first clock change: six alarms before `cmd alarm set-time`, zero after, nothing in the log. Building the same times in the device's own zone leaves all six intact.
- **Initialize from `latest_all.dart`, not `latest.dart`.** `FlutterTimezone.getLocalTimezone()` can return a legacy alias — `Asia/Katmandu`, with one `h` — that the trimmed database does not contain, and `tz.getLocation` throws. `latest_all.dart` carries the deprecated aliases. Turn an unresolvable zone into a `BridgeError` your page can display rather than a silent throw.
- **Re-arm from tomorrow, never `cancelAll`, and key ids by date.** The web app must not run in a background isolate, so the only way to keep a rolling window of reminders alive is to re-arm it on every UI start and after every `sync.changed` — and the obvious `cancelAll()` then reschedule **dismisses the notification the user is reading**. They opened the app *because* the reminder arrived; the re-arm wipes it out from under them about 600 ms later. A sync landing while it is on screen does the same. Clear from tomorrow forward, so a reminder already on screen keeps an id the re-arm never touches. Turning reminders off still clears from today. Ids derived from a list position shift when a past day drops out, so a re-arm can also overwrite the wrong day.
- **Serialise the re-arm against the user's own edits.** Persist the new hour *before* arming, and put arms behind one promise chain. Otherwise changing the hour arms first and persists second, the sync-driven re-arm reads the old value in the gap, and it schedules the old hour over the top — so the reminder the user chose silently does not happen.
- **The page computes the text, the host schedules it.** The data is in the host's SQLite while the formatting, the translations and the product judgement are in the web bundle, which cannot run in a background isolate. So take a *window* of already-formatted, dated lines in one method, where an empty list means "off" — that makes arm, re-arm and cancel one call, and keeps scheduling on the UI isolate.

### The home-screen widget

**A widget is native UI, and it is the one part of a Valence app that can only change in a store release.** Its layout, its sizing, the keys it reads and its receiver registration are compiled into the APK. Rewording a label on the home screen is a store submission; rewording the same label one tap away inside the app is an OTA bundle. Valence's pitch does not cover this screen, so **keep the native layout dumb and generic** — slots for a number and two lines of text — and let the page own the wording through the snapshot.

- **Android needs four pieces Valence does not generate:** an `AppWidgetProvider` subclass, a `RemoteViews` layout, an `appwidget-provider` XML and a receiver in the manifest. Roughly 90 to 150 lines, none of it app-specific.
- **Pass fully-qualified class names.** Your `applicationId` is the `appId` from `valence.config.json`, while the host's Kotlin package is Flutter's `namespace`, and the two normally differ. Plugins that build class names as `<applicationId>.<ClassName>` — `home_widget` does — then throw `ClassNotFoundException` inside their own Kotlin: invisible to `dart analyze`, invisible to every unit test, and reachable only with a widget actually placed on a home screen.
- **A flat map of string keys beats a JSON blob.** `RemoteViews` can only set text on a view, so a JSON snapshot has to be parsed in Kotlin for no benefit. Bound the map, and keep it to strings.
- **"Pushed" does not mean "shown".** `updateWidget` reports success whether or not the user has ever placed the widget. Return the installed count from `getInstalledWidgets()` so the page can say "widget not added" instead of claiming an update it cannot see.
- **Who refreshes it is a real fork.** "Never in a background isolate" is about *bundle activation transitions only*, and background sync is required — so a background isolate *may* refresh the widget. What it may not do is run the web app, because the page owns the wording.
  - **Recommended: the page builds the snapshot** on every UI start and after every `sync.changed`, the same shape as the reminder window above. The widget is then only as fresh as the last time the app was open, so **put only values that stay true for that long in it**. A "right now" marker is the obvious thing to put there and is wrong within the hour.
  - The alternative — a background isolate building the snapshot from SQLite — keeps the widget fresh and moves user-visible copy and formatting into the host, which is the one thing the one-web-codebase model exists to prevent. Take it and you maintain your copywriting twice.

## Background work

Sync runs on UI start, on resume, when connectivity returns, when the web app calls `sync.now`, and periodically through `workmanager` (at least every 15 minutes on Android, best effort through background tasks on iOS). Note that every Android build warns that future Flutter versions will refuse plugins which apply the Kotlin Gradle Plugin, and `workmanager` does; if that lands, drive `WorkManager` and `BGTaskScheduler` through a platform channel, because what Valence specifies is the triggers, not the package. Update transitions never run from a background isolate, so a background launch cannot consume a trial.

**The background isolate shares the UI's database.** sqflite registers open databases by path inside the platform plugin, not per isolate, so a `close()` in the background task invalidates the handle the UI is holding and the next bridge call dies with `database_closed`. Give both entry points one store instance and never close it. The sync lease serialises *syncs*; it does nothing about database lifetimes.

## Next

- [The full spec](/docs/reference/spec/), which is what to implement against if you are writing the host yourself
- [Testing OTA and sync locally](/docs/guides/local-testing/)
- [Data and sync](/docs/guides/data-and-sync/)
- [Update protocol](/docs/reference/update-protocol/)
- [Store policy](/docs/guides/store-policy/)
