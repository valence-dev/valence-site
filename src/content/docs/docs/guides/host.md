---
title: Flutter host guide
description: What the valence Flutter package does for you, what your app still owns, and the Android and iOS setup a package cannot write.
sidebar:
  order: 3
---

For startup stalls or SQLite lock warnings, capture [startup and database wait diagnostics](/docs/guides/startup-diagnostics/) before restarting; preserve the app database and account.


For reusable native features, register [ValencePlugin instances](/docs/guides/plugins/)
in `ValenceBuiltins(valence, plugins: [...])` after their native initialization.
Plugins own their permissions, setup and cleanup. Their fragments are merged at
codegen time; this does not download native code or replace the strict dispatcher.

The host is the native half of a Valence app. It goes through store review, and it rarely changes, because everything the user sees lives in the web bundle.

**The host runtime is a package.** [`valence`](https://pub.dev/packages/valence) on pub.dev is all of it:

```sh
flutter pub add valence
```

:::note
Valence is in beta. The runtime used to be *generated* into each app — about 1,500 lines of Dart — which meant every app carried its own copy and a fix to a security path reached nobody. It is a published package from 0.4 on. If your app has a generated host, see [Migrating from 0.3](/docs/getting-started/migrating-from-0-3/).
:::

:::caution[Platform status]
Android is tested. iOS is experimental and untested.
:::


## What the package does

Everything the rest of this page describes. You read it to understand the behaviour and to debug it, not
to implement it:

| Inside `valence` | Job |
|---|---|
| `ValenceServer` | A loopback HTTP server on `127.0.0.1` that serves the active bundle, with the per-launch nonce and the CSP header |
| `ValenceUpdater` | Fetches the pointer and manifest, verifies in the canonical order, downloads changed files, runs the trial and rollback state machine, collects garbage |
| `ValenceStore` | SQLite: `kv`, `bucket`, `outbox` and `prefs`, with the seed import and the pragmas that only fail on a device |
| `ValenceSync` | Incremental pull, local-first push, and the sync lease |
| `ValenceApp` | The WebView widget, the navigation lock, the foreground-only ready timer, the Android back gesture, and the log capture below |
| `Valence` | Opens all of the above, and backs the built-in `data.*`, `prefs.*`, `sync.*`, `app.*` and `bundle.*` bridge methods |

It brings `webview_flutter`, `sqflite`, `path_provider`, `cryptography`, `crypto`, `http`,
`url_launcher` and `connectivity_plus` with it, so you do not declare those yourself. `workmanager` is
deliberately **not** a dependency: it applies the Kotlin Gradle Plugin and warns on every Android build,
so registering background sync stays your choice (see [background work](#background-work)).

**That warning is a warning, not a failure, and it is not specific to `workmanager`.** Any plugin that
applies the Kotlin Gradle Plugin makes every Android build print that future Flutter versions may refuse
it — `workmanager_android`, `home_widget` and `app_badge_plus` are the ones Valence's own guides point
you at, and a build with all three still succeeds in debug and in release. Valence pins no Flutter or
plugin combination for you: it specifies the triggers and the capabilities, not the packages, so when a
plugin you chose does get refused you replace that plugin or drive the platform API through a channel of
your own. Nothing in `valence` applies KGP, so this warning never comes from the core package itself.

## What your app owns

```
lib/main.dart                ~20 lines: Valence.open + ValenceApp
lib/valence/handlers.dart    your own bridge methods, extending the generated ValenceBuiltins
lib/valence/bridge.g.dart    generated. never edited.
lib/valence/config.g.dart    generated. never edited.
pubspec.yaml                 the valence dependency and the three asset declarations
android/, ios/               the platform files below
```

```dart
// lib/main.dart
import 'package:material_ui/material_ui.dart';
import 'package:valence/valence.dart';

import 'valence/bridge.g.dart';
import 'valence/config.g.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final valence = await Valence.open(valenceConfig, hostBuild: 1);
  final handlers = AppHandlers(valence);
  runApp(
    MaterialApp(
      home: ValenceApp(
        valence: valence,
        dispatch: (raw, nonce) => bridgeDispatch(handlers, raw, nonce: nonce),
      ),
    ),
  );
}
```

Add the example's UI dependency with `flutter pub add material_ui` in the host; it must be a direct dependency in `pubspec.yaml`, as in the package's own example.

`hostBuild` is your Android `versionCode` or iOS `CFBundleVersion`; it is what `app.info` reports as
`host`. `ValenceApp` takes an optional `loading` widget and an `onError` builder if you want your own
first frame and your own "nothing to serve" screen.

Your bridge methods go in one class:

```dart
class AppHandlers extends ValenceBuiltins implements BridgeHandlers {
  AppHandlers(super.valence);

  @override
  Future<void> hapticsTap() async => HapticFeedback.lightImpact();
}
```

`ValenceBuiltins` is generated by `valence codegen` and already implements `app.*`, `data.*`, `prefs.*`,
`sync.*`, `open.external` and `bundle.*` by delegating to the runtime — which is also where the policy
for them lives: the writable-bucket check, the reserved `valence.` prefs keys, the `open.external` scheme
allow-list and the `data.list` clamp. **Do not reimplement one of those methods.** A hand-written copy
silently drops whichever rule it forgot, and `codegen` refuses a schema that keeps a built-in's name and
changes its shape, because the delegation would then pass the wrong arguments to the runtime.

The analyzer is the checklist: anything still abstract on `BridgeHandlers` is a method the package does
not implement, which means it is yours.

**Never vendor or patch the package.** A copy under another name, a `dependency_override` pointing at a
local directory, or an edit inside `.pub-cache` all put you back where 0.3 was: your own fork of the OTA
verification and the rollback state machine, with the next fix reaching someone else's app and not yours.
File an issue with the version from `pubspec.lock`.

### Read the WebView's logs

The package forwards the WebView's console, every page transition, every HTTP error and **every bridge
error it replies with** to its logger. You do not wire any of that up; you decide where it goes:

```dart
await Valence.open(valenceConfig, hostBuild: 1, log: (line) => myLogger.info(line));
runApp(MaterialApp(home: ValenceApp(valence: valence, dispatch: …, log: myLogger.info)));
```

It matters because without it a JavaScript error during your bundle's own bootstrap produces **nothing**:
no log, no `onWebResourceError`, just a dark rectangle, while the host is doing its job correctly. It is
the first thing to check when a bundle never commits — a throw at startup is the most common cause.

The bridge half matters for the same reason. `bridgeDispatch` never throws: it turns a handler exception
into an error reply, your `await call(...)` rejects inside an effect nobody awaited, and the failure
reaches neither a log nor a screen. A handler that throws on every call then looks exactly like one that
works — the UI says the reminder is set, and no alarm exists. The package logs those replies, so your own
handlers should throw `BridgeError` with a code from `BridgeErrorCode` and a message worth reading.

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
- **Build so the entry page references assets from the origin root.** Because the fallback serves the entry page at any depth, a relative asset URL in that page resolves against the request path instead of the origin root. With Vite's `base: './'` the page asks for `./assets/app.js`; served as the fallback for `/profiles/p-1`, the WebView resolves that to `/profiles/assets/app.js`, which has a file extension and so is a genuine 404. The page never runs, so nothing in it can tell you. A cold start always loads `/`, so this only shows up on a reload, a back gesture onto a nested route, or an iOS resume after the socket was reclaimed — a blank screen with no error. Use `base: '/'` in Vite; for SvelteKit, follow the [static build configuration](/docs/guides/web-app/#sveltekit-static-build). `valence bundle` warns if it spots one.
- **Verify a file from the content-addressed store the first time you serve it.** Check 7 hashes each file at download time, and nothing re-hashes the store on launch, so a file that rots on disk afterwards would be served corrupt for ever. Verify size and sha256 on first serve for the active manifest and cache that result for the manifest's lifetime; on a mismatch, delete the file, answer 500, and **remember the hash so it can be re-fetched**. A size comparison is not a substitute — a corruption that preserves length is exactly what a hash is for.
  - **Who re-fetches it is not obvious.** For a *pending* bundle it is step 6 of the next update check. For the bundle already being **served** there is no step 6 to reach: step 1 stops on `pointer.seq <= current`, and nothing else in the algorithm looks at the active manifest's files. That needs a **repair pass before step 1** — which the package does — or a rotted entry page is a permanent blank screen until some unrelated, newer release happens to ship.
- **Headers.** The entry page gets `Cache-Control: no-store` and `Content-Security-Policy` from the signed manifest. Other files get `Cache-Control: no-cache` and an `ETag` holding the file's sha256 from the manifest, and an `If-None-Match` naming that tag is answered `304` with no body. Every response has `X-Content-Type-Options: nosniff`.
- **Never serve a bundle file `immutable`.** This is the one header here that looks obviously right and is catastrophically wrong. A bundle file's URL is stable across releases — the path comes from your web build and the port survives a resume — so `/assets/index-Ba1jK_XS.js` means *different bytes in every release that emits that name*. Tell the WebView it may keep its copy for a year and it will: the new bundle downloads, verifies, activates, and the page on screen is still the old one. Nothing reports it. The update log says `committed`, because a trial only asks that some page call `ready()` and the old page obliges — so your rollback safety net has been satisfied by the exact code the release was supposed to replace, and the next genuinely broken release will not be rolled back either.

  Content-hashed file names do not save you: anything copied verbatim out of `public/` keeps its name, and so does any release where only such a file changed. `no-cache` is not `no-store` — the WebView keeps the bytes and revalidates, and a revalidation against `127.0.0.1` that matches is one round trip with an empty body. Valence's package does this for you.

### Resume

iOS can reclaim listening sockets while the app is suspended. On resume the host probes the server and rebinds the same port. If that works, the nonce is kept and the page keeps working. If it fails, the host rotates the port and the nonce and reloads the page, so an old page never runs against a port the host no longer owns.

**If you write your own resume handler, ignore the callback until start-up has finished.** On Android the lifecycle observer fires during the *first* launch, while the start-up sequence is still running, so a handler that touches the server, the store or the active bundle can run before any of them exists:

```
[valence] resume failed: LateInitializationError: Field '_server' has not been initialized.
```

It is harmless if you catch it and the next resume succeeds, but "the update check runs on resume" describes steady state and does not say when steady state begins — and the worse version is not the crash: it is a resume running an update check *alongside* the UI-start transition that has not finished. Guard on "has the host finished starting", or register the observer only after the first activation. `ValenceApp` does this for you (it ignores a resume until start-up completes, and runs the same triggers itself at the end of start-up); the rule is for a host that builds its own WebView.

**The guard covers the resume *work*, not the `app.lifecycle` event.** The same observer feeds the four-state event the page sees ([Lifecycle, connectivity and updates](/docs/guides/lifecycle/)), and a page that exists must be told the app went to the background during start-up — otherwise the first transition it hears about is the second one. `ValenceApp` emits the event unconditionally and suppresses only the port reclaim, the update check and the sync.

### Returning a file to the page

The bridge carries JSON strings only, so the local server is the only route from native bytes to the WebView — a photo from the camera, a generated PDF, a downloaded attachment. Serve them under `/_host/` with one call:

```dart
final url = await valence.publishHostFile(bytes, contentType: 'image/jpeg');
// url is relative: "/_host/f/<id>". Hand it straight to the page as an image source.
```

`bytes` is `List<int>` — read the file yourself first; passing a `File`, `XFile` or path does not compile. A `contentType` outside the allow-list below throws `ArgumentError` rather than guessing from the plugin's own MIME type. Get four things right, because each has a wrong answer that fails silently or dangerously:

- **The host mints the id, never the page.** 24 hex characters or similar, validated on the way back in against the same pattern that produced it. Never join a web-supplied path to a directory: `/_host/media/..%2Fsecret`, a short id and an upper-case id should all 404.
- **Hand the page a relative URL.** The port changes when a bind fails or a resume cannot reclaim the socket, and these ids end up in durable SQLite rows, so an absolute `http://127.0.0.1:<port>/…` stored against a row is dead after the next rebind and stays dead.
- **These bytes are not yours, so they must never be a document.** This branch serves whatever a camera, a download or a remote server produced, on the same origin as your bundle. Send `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; sandbox`, and take the `Content-Type` from an **allow-list of non-scriptable types** — never `text/html`, `application/xhtml+xml` or `image/svg+xml`. Without all three, `location.href = '/_host/dl/<id>'` loads attacker-supplied markup same-origin with no CSP at all; a JavaScript channel is injected per WebView, not per document, so that page can `fetch('/')`, read the nonce out of the entry page's `<meta>` tag, and use the whole bridge.
- **Keep `/_host/` out of the navigation allow-list.** Lock the main frame to the entry path and your bundle's own routes, not to the whole loopback origin. These URLs are for subresources.

Cache it with `private, max-age=31536000, immutable` — the bytes and MIME type at a published id never change.

**Pass the type the bytes actually are, because `publishHostFile` will not work it out for you.** It takes `contentType` from you and only checks it against the non-scriptable allow-list; it does not sniff the bytes, and it deliberately cannot, because an id is immutable once published and deriving the type instead would make new URLs disagree with every one already stored in a row. So **derive it from the leading bytes, not from the file's name.** A picker's `imageQuality` is a re-encode *request*, not a guarantee: a gallery pick can come back as PNG bytes in a `.jpg` path, and a host that reads the extension then serves `image/jpeg` over `89 50 4E 47`. `nosniff` is what keeps that safe, so this is a correctness bug rather than a security one: the browser believes your header, the image decodes by luck, and anything that reads the stated type is wrong. A correction is a new id: the old URL keeps serving the same bytes under the type it was born with, and fixing this does not rewrite what you already published.

#### Publication lifetime, revocation and reconciling

Every successful `publishHostFile` call writes a separate durable copy and MIME
sidecar with a fresh random id, even for identical bytes. Persist and reuse its
relative URL instead of publishing again whenever an image renders or a row is
read. The copy is independent of the source file and SQLite row: deleting either
does not revoke the URL.

Nothing collects these copies on its own. Restart, server rebind, OTA
commit/rollback, bundle garbage collection and sign-out all leave them, and there
is no quota, age limit, expiry or automatic eviction. **That is a decision, not a
gap:** your published URLs live in rows only your app can read, so a host-side
sweep by age or size would blank images you still reference, with nothing in
either log. What the host gives you instead is the explicit half — revoke a
publication in the same operation that deletes the thing that owned it:

```dart
await valence.revokeHostFile(url); // the relative URL publishHostFile returned
```

It deletes that publication's bytes and MIME sidecar and returns whether a copy
was there to delete, so revoking twice is a `false` rather than an error and a
delete path is safe to re-run after a crash. Anything that is not one of your own
publication URLs throws `ArgumentError`: the id is matched against the same
pattern that minted it and the path is rebuilt from the match, so nothing a caller
wrote is ever joined to a directory. The bytes go before the sidecar, because a
serve needs both — if the process dies between the two deletes, the URL already
404s.

For the copies no delete path can reach — a publish whose owning row never got
written, because the app died in between — list what is on disk and reconcile it
against your own rows:

```dart
for (final file in await valence.listHostFiles()) {
  // file.url, file.sizeBytes, file.modified
  if (!myRowsReference(file.url)) await valence.revokeHostFile(file.url);
}
```

`listHostFiles` reads the directory, not the sidecars, so it reports no content
types. Its URLs are exactly what `revokeHostFile` takes.

Two things revocation is not. **It is native-only, on purpose:** there is no
bridge method for either call, because publishing is native-only too, so the page
never holds the authority to delete bytes out of app-private storage or to
enumerate what is there. It asks one of your methods, which decides. And **the
WebView's cache is not the disk:** `/_host/` responses stay `immutable` for a
year, so a document that already loaded one may keep rendering it from the browser
cache after the file is gone, and bytes the page copied into a canvas, an object
URL or its own storage were never yours to recall. Revocation reclaims disk and
ends new reads; it is not secure erasure of what the page already has. A page that
must stop showing an image drops the URL from its row and re-renders.

So revoke in the same operation that deletes the row, and "removing the photo
removed its copy" becomes a true thing to tell the user. Do not treat publication
as account-scoped authorization, and avoid publishing material that needs
guarantees the paragraph above withholds. Do not sweep the private `host/`
directory by age — durable rows may still hold those URLs — and do not reset app
data to reclaim space, which also destroys the user's database and unsent writes.

There is deliberately no way in. The server is GET and HEAD only, the nonce is checked by `bridgeDispatch` and never on HTTP, and the port is not a secret, so a `PUT /_host/…` would let any app on the device write into your app's private storage unauthenticated. Bytes going outward are regenerated host-side from parameters: the page says what to draw, and the host draws it.

### The Android back gesture

**`ValenceApp` handles this; it is here so you know what it is doing.** A `Scaffold` holding a `WebViewWidget` has one route, so the system back gesture pops it and **closes the app** from any sub-screen. It is the most common complaint about WebView apps on Android and the first thing a Play reviewer tries. The package asks the WebView first:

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

**A screen your page opens without a history entry is not something Back can return from, and Back then closes the app.** This is the one requirement the host cannot meet for you. `canGoBack()` asks the WebView, and the WebView only knows about History API entries — so a detail view switched on by a piece of local component state (`selected`, `open`, a router that renders without pushing) leaves the back stack empty, `canGoBack()` answers false, and `SystemNavigator.pop()` finishes your activity. What the user sees is the app vanishing, or the app they were in before yours coming back, from a screen that visibly had a list behind it. Every view the user can reach needs `history.pushState` on the way in and `popstate` handling on the way out, including views your own UI has a button to leave. It looks like a host defect, but an activity dump shows the page never pushed a history entry.

Two more things worth knowing. `onNavigationRequest` never fires for `history.pushState`, so the navigation lock gives you no hint that the page has history at all — which is why nothing in the host can warn you about the paragraph above. And going back is safe against a reverted trial: every entry is a same-origin loopback path answered from the *currently served* manifest, so the URL survives and the bytes behind it are always whatever is live.

**A view opened from a deep link on a cold start cannot be backed out of with `history.pushState`.** The app starts on the link's route with no user gesture yet, and Chromium marks a history entry pushed without a user gesture as skippable, so Back skips it and leaves the app. Treat a link-opened view as the entry point instead: give it its own visible close or back control that navigates in-app (for example `history.replaceState` to the list, or render the list underneath), and accept that system Back from that first view exits the app. See [deep links](/docs/guides/deep-links/).

## When the OS kills the WebView

The page runs in its own, lower-priority process. Under memory pressure Android
kills that one before yours — and because no released `webview_flutter_android`
exposes `onRenderProcessGone`, the WebView then kills your app process too, so the
user is back on the launcher. **Valence cannot prevent this on Android;**
closing it needs native code, and the honest version of that — including why an
eviction during a trial costs that release one of its two strikes — is in
[startup diagnostics](/docs/guides/startup-diagnostics/). Where a platform does
report the loss — iOS, which blanks rather than killing — the host reloads the same
bundle at the route you were on, spends no trial strike on it, and your page sees
an ordinary reload. Keep anything the user would miss in SQLite, which survives
either outcome.

## The navigation lock

- The main frame is locked to `http://127.0.0.1:<port>/`. Other URLs open externally through `url_launcher`.
- **No off-origin subframes.** A JavaScript channel cannot tell which frame sent a message, so embeds such as video and payments open externally or in a separate WebView that has no channel.

## Platform setup

A Dart package cannot write native project files, so these are yours except for the changes `valence codegen` makes: adding core library desugaring and raising Flutter's template `compileSdk` default to 37 in the app's Gradle file, and adding `INTERNET` to the main manifest if missing.

**Android**

- `<uses-permission android:name="android.permission.INTERNET"/>` inside `<manifest>`, outside `<application>`, in `android/app/src/main/AndroidManifest.xml`. The host serves the web app from a local (loopback) server, and Android refuses any socket without this permission. `flutter create` declares it only for debug and profile, so debug works but release shows a start-up error without it. `valence codegen` adds it to the main manifest if missing; the `doctor` row `Android internet` fails until it is there.
- A network security config that permits cleartext traffic to `127.0.0.1` only (`res/xml/network_security_config.xml`).
- `dataExtractionRules` and `fullBackupContent` that exclude the `valence/` directory from backups.
- Core library desugaring in `android/app/build.gradle.kts` (or `build.gradle`, where the flag is `coreLibraryDesugaringEnabled true`): `isCoreLibraryDesugaringEnabled = true` inside `compileOptions`, and `coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.4")` in `dependencies`. Every host needs it, even with notifications off, because `valence` depends on `flutter_local_notifications`. `valence codegen` writes both lines, so run it again after `flutter create` makes `android/`. If your Gradle file has no `compileOptions` block, codegen warns and leaves the file alone, and the `doctor` row `Android desugaring` fails until both lines are there.
- `compileSdk` must be at least 37. Codegen rewrites only `compileSdk = flutter.compileSdkVersion` to `compileSdk = 37`; it warns about other values below 37 rather than replacing them. The Android Gradle plugin (AGP) and Gradle wrapper stay yours: use AGP 9.1.1 or later and Gradle 9.3.1 or later. Codegen never edits either, and `codegen --check` changes no Gradle files. Check doctor's separate `Android build` row for these minimums; a value it cannot read needs checking by hand.

Create these three files under `android/app/src/main/res/xml/`, matching the package's example. The [Android network policy](https://developer.android.com/privacy-and-security/security-config) permits cleartext only on loopback:

```xml
<!-- network_security_config.xml -->
<network-security-config>
  <base-config cleartextTrafficPermitted="false" />
  <domain-config cleartextTrafficPermitted="true">
    <domain includeSubdomains="false">127.0.0.1</domain>
  </domain-config>
</network-security-config>
```

The [backup rules](https://developer.android.com/identity/data/autobackup) exclude the bundle state from both cloud backup and device transfer, while leaving user data eligible for backup:

```xml
<!-- valence_backup_rules.xml: Android 11 and earlier -->
<full-backup-content>
  <exclude domain="file" path="valence/" />
</full-backup-content>
```

```xml
<!-- valence_data_extraction_rules.xml: Android 12 and later -->
<data-extraction-rules>
  <cloud-backup>
    <exclude domain="file" path="valence/" />
  </cloud-backup>
  <device-transfer>
    <exclude domain="file" path="valence/" />
  </device-transfer>
</data-extraction-rules>
```

Add these attributes to the existing `<application>` element in `android/app/src/main/AndroidManifest.xml`, keeping its other attributes and children:

```xml
android:networkSecurityConfig="@xml/network_security_config"
android:fullBackupContent="@xml/valence_backup_rules"
android:dataExtractionRules="@xml/valence_data_extraction_rules"
```

**iOS**

- The App Transport Security loopback setting. Never `NSAllowsArbitraryLoads`.
- `NSURLIsExcludedFromBackupKey` on the `valence/` directory, set from `AppDelegate`.

Plus the asset declarations, in `pubspec.yaml`:

```yaml
flutter:
  assets:
    # Flutter asset directories are NOT recursive, so both builtin lines are needed.
    - assets/valence/builtin/
    - assets/valence/builtin/files/
    - assets/valence/seed.db
```

A missing `builtin/files/` line is a blank screen on first launch with nothing in the log, because the
manifest verifies and then every file it names is absent.

Excluding `valence/` from backups means a restored device starts clean from the built-in bundle, with a new install id. That avoids a cloned rollout cohort and a stale trial. The SQLite database lives outside `valence/` and is backed up, because it holds user data.

## Native value

Apple rejects apps that are only a repackaged website (guideline 4.2). Ship at least **two** of these in the host before the first store submission:

| Item | Package (pin) | Native setup Valence does not generate |
|---|---|---|
| an offline-first cold start | — | none; the built-in bundle and the seed are it |
| local notifications driven by synced data — **as fresh as the last UI start**, see below | `flutter_local_notifications` + `connectivity_plus`, resolved **together** | requesting `POST_NOTIFICATIONS` at runtime, `RECEIVE_BOOT_COMPLETED` and the plugin's three receivers, a notification channel created at init, and the timezone setup in [local notifications on Android](#local-notifications-on-android) |
| a home-screen widget fed by a snapshot — **as fresh as the last UI start**, see below | `home_widget` **0.10.0** (`^0.8.x` fails the Android build inside the plugin's own Kotlin) | an `AppWidgetProvider`, a layout, an `appwidget-provider` XML and a manifest receiver on Android; a widget extension and an App Group on iOS. See [the home-screen widget](#the-home-screen-widget) |
| native share and haptics | `share_plus` inside `valence`, plus Flutter's own `HapticFeedback` | schema-14 `share.image` accepts bounded inline PNG/JPEG bytes or an active signed bundle image, with a caption; no storage permission. See [image sharing](/docs/guides/image-sharing/) |
| a biometric lock | `local_auth` | `MainActivity` must extend **`FlutterFragmentActivity`**, not `FlutterActivity`, or every `authenticate()` throws `PlatformException(no_fragment_activity)` |

Record what you ship under `nativeValue` in `valence/valence.config.json`: `offline`, `notifications`, `widget`, `share`, `haptics`, `biometric` or `links` ([deep links](/docs/guides/deep-links/) into the app). `doctor` wants at least two.

Capabilities with app-owned native setup need Android checks after configuration; a clean build, passing tests and a green `doctor` result do not verify that setup. `flutter create` also rewrites `MainActivity`, so leave a comment on the `FlutterFragmentActivity` line saying why it is there.

**Resolve these packages together, not one at a time.** The conflict observed on 2026-10-17 involved the older 19.x notification plugin: its Linux implementation required `dbus ^0.7.8`, while `connectivity_plus` required `dbus ^0.8.0` through `nm`. The 0.5 built-in reminder stack (`flutter_local_notifications` 23.0.4+ with `connectivity_plus` 7.3.2) resolves without that override. If an app still pins 19.x directly, review its app-owned notification calls before upgrading. Remove an override added solely for the old conflict and run `flutter pub get` to verify the complete graph; preserve unrelated constraints the app still needs.

**Two of these are only as fresh as the last UI start, and nothing can make them fresher.** Two rules here are each right and jointly limiting: a background run cannot reach the WebView, and the page owns the data model and the wording, because the page is the only part that knows the product. So a background sync can pull a fresh week into SQLite and then do nothing with it — it cannot extend the reminder queue past what the last UI start scheduled, and it cannot refresh the widget's snapshot. **A reminder set once and left alone runs dry; a widget shows a stale day** — on exactly the phone whose owner has not opened the app, which is the phone these features exist for. Design for it: re-arm on every UI start and on every `sync.changed`, schedule as far ahead as the data allows rather than as far as the UI is showing, and say in your product what "last updated" means. The alternative, a second copy of the wording in Dart, is a copy that cannot ship over the air — the thing Valence exists to avoid. A host-side template a background run could fill is the obvious fix and is **not** shipped.

**A capability whose success is asynchronous should report what the host knows, not `ok`.** `notify.schedule` is the trap: on Android 13+ without `SCHEDULE_EXACT_ALARM` or `USE_EXACT_ALARM` the alarm is quietly downgraded or refused, so the bridge call succeeds in a few hundred milliseconds, `notify.pending` lists the reminder, the receiver even registers — and it arrives late or never. Return `exact` / `inexact` / `blocked` from `AlarmManager.canScheduleExactAlarms()` and put it on the permission type so your UI can say so. Google Play restricts `USE_EXACT_ALARM` to apps whose core function is alarms or calendars, so a reminder app either justifies it in review or accepts inexact delivery.

**Every bridge method that sets durable native state needs a matching read.** The page is the only owner of "a reminder is set at 06:00" or "the widget says 6 of 7", it keeps that in a pref it writes non-atomically, and without a read-back it cannot check what it actually armed. One app sat with a card reading 12:00 PM and six alarms at 06:00 and had no way to tell.

**A bridge method that throws is invisible to everybody.** `bridgeDispatch` turns it into an error reply, the page's `await call(...)` rejects inside an effect nobody awaited, and nothing reaches a log or a screen. The package logs every error reply it sends, so [give it a logger](#read-the-webviews-logs) and throw `BridgeError` with a message worth reading. Without that, the timezone bug below costs an afternoon instead of one log line.

On iOS, never put the SQLite file in a shared container: the system kills an app that suspends while holding a lock on a shared file. Write a small JSON snapshot into the App Group container for the widget instead.

### Local notifications on Android

For built-in `notify.*`, use [Local reminders and badges](../local-notifications/). Permission requests are explicit through `notify.permission({request: true})`; initialization does not prompt. The older app-owned scheduling observations below need the plugin-version qualification shown.

Everything here is silent when it is wrong. The call succeeds, the UI says "Set", and nothing is ever delivered.

- **Build setup.** `flutter_local_notifications` fails the build with "requires core library desugaring to be enabled" until `android/app/build.gradle.kts` sets `isCoreLibraryDesugaringEnabled = true` and adds `coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.4")`. A 1.x desugar library fails the same build. `valence codegen` writes both lines; see [platform setup](#platform-setup).
- **Declare `RECEIVE_BOOT_COMPLETED` and the plugin's three receivers** — `ScheduledNotificationReceiver`, `ScheduledNotificationBootReceiver` with the boot intent filter, and `ActionBroadcastReceiver` — in your own manifest. **Android cancels every alarm at shutdown**, and the only re-arm triggers this architecture gives you are a UI start and a `sync.changed`, while the user opens the app *because* a reminder arrived. So without these, one overnight reboot ends the schedule and nothing ever rebuilds it.
- **Permission.** Android 13+ needs `POST_NOTIFICATIONS`, and the plugin already *declares* it — so your job is to **explicitly request it when the user enables reminders and report the result** (`requestNotificationsPermission()`). A denied permission is otherwise indistinguishable from a working one: you schedule into a void on every modern device, with no error anywhere.
- **Create the channel at init, not on first post.** Android silently drops a notification whose channel does not exist, and the plugin only creates the channel when a notification is *shown* — so if posting is what is broken, the channel never exists and never will.
- **Delivery is best effort.** `SCHEDULE_EXACT_ALARM` is **not pre-granted to a fresh install** of an app targeting API 33 or later, even when the manifest declares it — and a backup-and-restore onto Android 14 takes it away from an app that had it (`logcat` says the package "lost permission to set exact alarms"). The plugin then records `inexactAllowWhileIdle`, and the alarm can sit minutes past its due time, still pending. `USE_EXACT_ALARM` is the one granted automatically, and Play restricts it to alarm-clock and calendar apps. A morning reminder does not need to be exact: prefer `inexactAllowWhileIdle` and report the mode you got, so the UI can say "Android may deliver this late" instead of lying.
- **Older app-owned wall-clock scheduling (observed plugin 19.x): set `tz.local` from the device's real zone.** The schema-11 built-in uses plugin 23.0.4+ with explicit absolute UTC one-shot deadlines (see [built-in reminders](../local-notifications/)); this historical observation is about the custom daily-reminder implementation. The plugin re-derives every stored notification against `tz.local` whenever the clock, the timezone or the device changes. Scheduling an absolute instant (`tz.TZDateTime.from(utc, tz.UTC)`) passes every unit test and then **deletes every scheduled alarm** on the first `TIME_SET` — six before a clock change, zero after, nothing in the log. Building the same times in the device's zone leaves all six intact.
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

The package runs sync on UI start, on resume, when connectivity returns, and when the web app calls
`sync.now`. The **periodic** trigger is yours, because it needs a native scheduler:

```dart
@pragma('vm:entry-point')
void callbackDispatcher() {
  Workmanager().executeTask((task, data) async {
    // The plugin is not registered in this isolate until you ask for it (§5.1).
    DartPluginRegistrant.ensureInitialized();
    final result = await Valence.backgroundSync(valenceConfig);
    // `executeTask` wants a `Future<bool>`, and `backgroundSync` returns a `ValenceSyncResult` — so
    // returning it directly does not compile. `true` means "done, wait for the next period".
    return true;
  });
}
```

**Return `true` even for a run that found nothing, or an offline one.** `false` tells WorkManager to
retry with backoff, and the package already syncs on resume and when connectivity returns — so a failed
background run has a better trigger waiting for it than an exponential backoff. Return `false` only if
you have a reason WorkManager's schedule is the right recovery, and look at `result.reason` to decide:
`offline` and `busy` both mean "nothing is wrong, try later".

Drive it from `workmanager` on Android or `BGTaskScheduler` on iOS. Android's
[minimum repeat interval is 15 minutes](https://developer.android.com/develop/background-work/background-tasks/persistent/getting-started/define-work#schedule_periodic_work),
not a guaranteed cadence: constraints and system optimizations can delay or skip a run. Keep the
foreground and reconnect triggers; one successful background callback does not prove when the next
will run. BGTaskScheduler is best effort, and iOS is experimental and untested.

`valence` does not depend on `workmanager` on purpose: it applies the Kotlin Gradle Plugin, which
makes every Android build warn that future Flutter versions will refuse such plugins. If that lands,
drive `WorkManager` and `BGTaskScheduler` through a platform channel — what Valence specifies is the
triggers, not the package. Update transitions never run from a background isolate, so a background launch
cannot consume a trial.

**The seed is extracted once per host build, not on every launch.** `Valence.open` is awaited before `runApp`, so copying a multi-megabyte asset to disk and attaching it belongs on the first launch and after a host upgrade — not in front of every cold start. The package stamps it and skips the copy when the stamp matches; a host that re-extracts unconditionally pays for it on every launch, before the first frame.

**The background isolate shares the UI's database.** sqflite registers open databases by path inside the platform plugin, not per isolate, so a `close()` in a background task invalidates the handle the UI is holding and the next bridge call dies with `database_closed`. The package therefore has no `close` at all, and `backgroundSync` reuses the same instance — which is one of the reasons it is the package's job and not yours. The sync lease serialises *syncs*; it does nothing about database lifetimes.

**The two isolates still race for the *open*, and an app update is when it happens.** A schema migration
runs in `BEGIN EXCLUSIVE`, and the launch that runs it is the launch WorkManager fires your
already-registered periodic job on. The loser sees this:

```
I flutter : error DatabaseException(database is locked (code 5 SQLITE_BUSY))
            sql 'BEGIN EXCLUSIVE' args [] during open, closing...
```

The sync lease cannot help, because the lease lives inside the database being opened, and
`busy_timeout` cannot either, because the lock is refused before the connection that would wait on it
exists. So the package handles it:

- a locked open is **retried** five times, a second apart;
- if it is still locked, `backgroundSync` returns `reason: "busy"` rather than throwing — nothing was
  attempted, and the UI isolate holding the file is itself about to sync, so a WorkManager `FAILURE` would
  be backoff for a condition that has already cleared;
- `Valence.open` rethrows instead, because an app with no store cannot start. The retry is what makes
  that rare.

You do not need to do anything about this, but it is worth knowing that `busy` in a background run's
`reason` is normal on an upgrade launch and not a bug to chase.

## Next

- [Testing the host widget](/docs/guides/host-widget-tests/), the runtime's lifecycle, navigation and ready-timer harness
- [The full spec](/docs/reference/spec/), which is what the package implements and what to read when debugging it
- [Testing OTA and sync locally](/docs/guides/local-testing/)
- [Data and sync](/docs/guides/data-and-sync/)
- [Update protocol](/docs/reference/update-protocol/)
- [Store policy](/docs/guides/store-policy/)

## Existing APIs

[Your own backend](/docs/guides/your-backend/) documents `http.request` (since 4; version 3 provides batch reads and sync status), its generated `HttpResponse {status, headers, body}`, and the reference REST sync adapter. Regenerate and ship a store build for the new method and compiled `http.origins` origins; guard calls on older hosts with `has()`. The host attaches the stored auth token, returns redirects without following them, caps request bodies at 64 KiB, decompressed response bodies at compiled http.maxBodyBytes (default 65536, range 1..262144), and headers at 16 KiB, and applies a 20-second deadline. An authenticated 401 also emits `auth.expired` once per request. Native HTTP is online RPC; offline records still need SQLite and the sync protocol. Android is tested; iOS is experimental and untested.

The database-version-2 upgrade preserves existing queued operations and gives them a durable insertion ordinal. Pull progress is separate from completed pairs, and updater step 7 retains the sync lease until pending publication finishes. See [complete pulls and ordered writes](/docs/guides/data-and-sync/#complete-pulls-and-ordered-writes).

ValenceApp also owns edge-to-edge layout, system text zoom and appearance publication. Apply content padding in your HTML using the host CSS variables; see [Safe areas and accessibility](/docs/guides/accessibility/).

## Task restoration

Schema 8 adds `state.save({json})` and `state.restore()` for a task-local UI blob (65,536 JSON UTF-8 bytes). ValenceApp restores the local path/query/hash after OS process reclamation. Explicit task closure starts fresh; a different bundle seq clears the snapshot. Save promptly and keep durable records in SQLite. iOS is experimental and untested. [Setup and limits](/docs/guides/state-restoration/).

## OS links

The runtime captures OS links early in `Valence.open` and cancels the listener when `ValenceApp` is disposed. Background sync does not start it. Configure compiled origins and native registrations as described in [deep links](/docs/guides/deep-links/); the WebView navigation lock remains unchanged.

## OS permissions

Use the [permissions guide](/docs/guides/permissions/) for the store-compiled allowlist and native setup. Schema 10 adds checks, foreground requests, settings and resume deltas. A grant does not implement a native feature. iOS is experimental and untested.


## Local reminders

Local notification dependencies require Android desugaring even if notifications.enabled is false; `valence codegen` writes it (see [platform setup](#platform-setup)). Enabling the group additionally needs the notification drawable, receivers and manifest permissions. iOS needs a notification-center delegate. iOS is experimental and untested. [Setup and API details](/docs/guides/local-notifications/).

## Opt into push

Remote push is opt-in in schema 12: `push.token`, passive/explicit `push.permission`, consuming `push.initial`, `push.received`, `push.tapped` and `push.tokenChanged`. Install the optional `valence_push` package and pass `createFirebasePush()` after Firebase initialization; core-only hosts do not include Firebase. Exact data-only sync hints use the existing native sync without touching OTA state. Android notification images use FCM background display; foreground messages reach the page. **Remote push (FCM) was built and run on Android, end to end. That covers foreground, background, killed-process sync, notification taps and image notifications. Token rotation has not been observed yet. iOS is experimental and untested.** See [Remote push](/docs/guides/remote-push/) for the required native setup, top-level background callback, images and test checklist.

## Live development

[Live development inside the host](/docs/guides/development/) connects a debug build to a Vite-compatible server with the ordinary native bridge and HMR. Profile/release builds exclude the proxy. Use a separate development app id and test accounts. Signed OTA and offline checks run without the dev define.
