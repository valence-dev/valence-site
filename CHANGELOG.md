# Changelog

## 0.4.0-beta.1

The docs now match Valence 0.4.0-beta.1, after a new developer built an app from these pages alone and logged where they got stuck. **Android is tested; iOS is experimental and untested.**

- **`valence codegen` writes Android core library desugaring** into the host's `android/app/build.gradle.kts` (or `build.gradle`). Every host needs it, even with notifications off. Run `codegen` again after `flutter create` makes `android/`. `doctor` has a new `Android desugaring` row. [Host](https://getvalence.dev/docs/guides/host/#platform-setup)
- **`doctor` now fails when `appId` and the Android `applicationId` differ.** Nothing writes `applicationId`; `flutter create` derives it from `--org` and the project name, so set it by hand. The forced-update screen and `app.openStore` open the Play listing for `appId`. [Quick start](https://getvalence.dev/docs/getting-started/quick-start/#before-your-first-android-build)
- **The quick start says what the project root is,** and that the app id, OTA URL and sync URL are compiled into the host and every signed bundle.
- **`.valence/test-matrix.json` and `.valence/stack-check.md` are documented.** An empty test-matrix layer is a warning meaning the package suite covers it. Both files are committed. [Configuration](https://getvalence.dev/docs/reference/config/)
- **`nativeValue` accepts `links`** (deep links).
- **The back gesture has a documented limit:** a view opened from a deep link on a cold start cannot be backed out of with `history.pushState`. Give it its own close control. [Host](https://getvalence.dev/docs/guides/host/#the-android-back-gesture)
- **Data and sync:** starter rows go in a read-only seeded bucket, the bridge `version` of a generated project starts at the template's revision (around 20), and the schema file is `bridge.schema.json`.
- **Local testing and releasing:** airplane mode alone is not an offline test while `adb reverse` forwards are up, integration tests uninstall the app, a leftover server can hide a port mismatch, and a SvelteKit recipe keeps rebuilds reproducible for rollbacks.

## 0.4.0-beta.0 (2026-11-21)

The first public beta. **Android is supported; iOS is experimental and untested.** See the [release notes](https://github.com/valence-dev/valence/releases/tag/v0.4.0-beta.0)
for a summary and the known limits.

### what a startup phase normally costs, and a KGP warning that is not a failure

- **The startup-diagnostics guide now names what each phase does**, so a duration becomes a judgement rather than a number. The plugin phases (`links`, `push`, `services`) carry a one-off registration cost on the first launch after an install that is not proportional to what you declared — on one device, `links` was 2292 ms of a 3268 ms first `open` for an app with a single custom-scheme origin and no App Links. If `links` or `push` is your largest number, that is the platform channel, not your code. [Startup diagnostics](https://getvalence.dev/docs/guides/startup-diagnostics/)
- **The Kotlin Gradle Plugin warning is a warning, not a failure,** and is not specific to `workmanager`. `workmanager_android`, `home_widget` and `app_badge_plus` all apply KGP and all make an Android build warn that future Flutter versions may refuse such plugins; a build with all three still succeeds. Valence pins no Flutter/plugin combination, because it specifies triggers and capabilities rather than packages. [Host](https://getvalence.dev/docs/guides/host/)
- **A picker fixture, for anyone automating a gallery test.** A picked `content://` URI can stop being readable between the pick and the read, and the provider's error surfaces as `E_INTERNAL` — which is the honest answer, so keep the boundary rather than retrying around it. Publish your own image and select that. [Local testing](https://getvalence.dev/docs/guides/local-testing/)
- **One page still said the `(dated <n>ms ago)` lease trail contained the database wait.** It does not: the clock is sampled after that wait on purpose. Corrected.

### a rollback that cannot serve its replacement now says so

A release given up on after its ready window has its cached rows dropped and its `data.cache` writes refused until the replacement document starts. If serving that replacement fails, the refusal correctly stays up — but until now nothing said so: the error escaped a timer unnamed, and the app sat on the failed page with its cache closed and no line in the log. The host now logs it, naming the trial and the error. Nothing an app does changes. [REST cache](https://getvalence.dev/docs/guides/rest-cache/)

### four review findings in the same day's own work

- **A pulled row with a negative `usn` is refused by the row shape.** `usn: -2` means a cache overlay and `-1` means a pending write, so a pulled row at either would be a server row no page could tell from its own cache — and the static sync variant, which takes its cursor from the index rather than from the rows, had no check that would stop it. No change if you run a sync server: a USN counts from 1.
- **The REST cache guide's prune example read `row.k`**, which is the sync *wire* row; the `Row` your bridge returns is `{key, value, usn}`. The snippet did not compile in TypeScript and never terminated in JavaScript. Fixed.
- **"The widget store bounds key count and value length" described something Valence does not have**, and the claim it supported — that the REST cache is the only unbounded store — was an over-claim too: `prefs.set` has no cap either. Both corrected; the cache is the one where the absence matters, and the bounds that do exist are named accurately.
- **`doctor`'s `REST cache` row cannot fail from the CLI**, which refuses an invalid grant at config load. The spec said otherwise.

### tell a direct host kill apart from a renderer eviction

Android has two ways of taking your process, and until now the guide described one of them in detail and the other in a clause. A direct low-memory kill names *your* package in the `lowmemorykiller` line, reports `reason=3 (LOW_MEMORY)` for the host itself and carries no Chromium termination line — so it is not the unhandled renderer loss that the rest of that section is about, and no renderer callback or future shim would prevent it. The startup-diagnostics guide now gives it its own case, side by side with the eviction signature, says it is likeliest during an excursion to native Settings or a picker (a backgrounded process is what the OS picks), and says what recovery you actually get: durable data always, the route and blob only if the OS kept the task, and nothing at all that keeps the process alive. Capture logcat and exit-info before letting the app restart. [Startup diagnostics](https://getvalence.dev/docs/guides/startup-diagnostics/#the-other-death-android-kills-the-host-directly).

### four things an app has to get right that the docs only implied

Each one cost a test app an iteration and looked like a host defect until it wasn't.

- **Back closes your app if a view has no history entry.** `canGoBack()` sees History API entries and nothing else, so a detail screen switched on by component state leaves the back stack empty and the host finishes the activity. The host guide says what the user sees and why nothing can warn you about it — `onNavigationRequest` never fires for `pushState`. [Host guide](https://getvalence.dev/docs/guides/host/#the-android-back-gesture).
- **A cold start can carry both a link and a reminder, and the last event wins — not the last `await`.** `link.initial` and `notify.initial` are separate mailboxes; applying them in a fixed order routes to the older destination whenever the user's tap was the other one. [Deep links](https://getvalence.dev/docs/guides/deep-links/).
- **`timing` describes one request, not the page.** Exact-alarm access can change between two calls, so a "may be late" warning kept in module state outlives the condition and tells a user who has just granted access that their reminders are still inexact. [Local notifications](https://getvalence.dev/docs/guides/local-notifications/).
- **A prerelease tarball replaced at the same path can keep its old lock integrity**, `--force` included, so verify the lock entry and uninstall before reinstalling. [Migrating from 0.3](https://getvalence.dev/docs/getting-started/migrating-from-0-3/).

### say what bounds the REST cache, because nothing does

`data.cache` caps one value at 64 KiB and nothing else — not the row count, not the total bytes, not their age — so a page that never prunes fills the device, and clearing app data is then the user's only remedy. The REST cache guide now has a section on it with the prune pattern that works and the measurement nobody had written down (`data.list` returns `usn: -2` for exactly the cache rows, which `data.count` cannot tell you because it counts the merged view on purpose). `valence doctor` reports the grant and the missing ceiling in a `REST cache` row. The compiled ceiling itself — per-bucket `maxRows` or one `cacheMaxBytes`, oldest write evicted first — is not in 0.4: the cache table has no written-at column. [REST cache](https://getvalence.dev/docs/guides/rest-cache/#nothing-bounds-the-cache-except-you).

### the release warning names the events too

`valence bundle --requires-bridge <n>` warns when you pin below your schema version, and it listed only the methods. An event declared above the pin needs the newer host exactly as much — the older host never emits it — and failed more quietly: nothing thrown, nothing logged, a subscription that waits for ever. Both kinds are now counted and named, with what each does on the old host (`throws E_UNSUPPORTED` / `never emitted`), and the singular case reads as a sentence. [CLI reference](https://getvalence.dev/docs/reference/cli/#requiresbridge-is-a-one-way-door).

### a busy sync can say who is holding it

`sync.status()` gains `leaseKind` and `leaseAgeMs`: which run holds the sync lease — `foreground`, `background` or `push` — and for how long. Before this, `reason: "busy"` said a run was refused and nothing could say by what, so a stuck-looking sync could be described but not diagnosed. Both are null whenever a run starting now would not be refused, including a lease the host is about to take over. Nullable returned fields at built-in revision 20: declare them, regenerate and ship a store build. The host log carries the same facts, with one line per refusal and a line each for taking and releasing the lease, so a lease a cancelled background job never released is a missing line rather than a guess. [Sync outcomes](https://getvalence.dev/docs/guides/sync-outcomes/#busy-finding-out-who-is-holding-the-lease), [startup diagnostics](https://getvalence.dev/docs/guides/startup-diagnostics/).

### tell two copies of the CLI apart

`valence version --build` appends a digest of the CLI file, and `doctor` opens with a `CLI build` row carrying the same pair and the path it read. The version names a release, so a vendored CLI and a newer published one can report the same string while generating different code — which is how a built-in the newer copy knows about silently becomes your own method. Plain `valence version` is unchanged. [CLI reference](https://getvalence.dev/docs/reference/cli/#version).

### four fixes from two independent reviews

- A sign-out or account switch can no longer be undone by a response already in flight: each `http.request` carries the cookie jar's generation, and a response whose generation has moved on has its `Set-Cookie` dropped. [Accounts](https://getvalence.dev/docs/guides/accounts/), [persistent sessions](https://getvalence.dev/docs/guides/persistent-sessions/).
- A renderer recovery while the app is backgrounded arms the trial's ready window without starting it, so background time no longer spends a strike. [Startup diagnostics](https://getvalence.dev/docs/guides/startup-diagnostics/).
- A bundle being rolled back cannot refill the REST cache on its way out: `data.cache` answers `E_DENIED` from before the drop until the replacement page starts. [REST cache](https://getvalence.dev/docs/guides/rest-cache/).
- `codegen` no longer throws on an event payload field named after an `Object` member.

### two confusing numbers, named properly

- A built-in's reserved revision is not the `since` to declare: the REST cache guide and the config reference now say `max(18, your next schema version)`, and a changed built-in is told to restore its recorded `since` rather than offered a `.v2` rename.
- A cache-enabled bucket is still pulled, so a sync server must answer for it — an overlay-only bucket with an empty page, because any non-200 pull makes the run report `failed` and stops sync freshness advancing. [REST cache](https://getvalence.dev/docs/guides/rest-cache/), [config](https://getvalence.dev/docs/reference/config/).

### response size grants

Optional compiled `http.maxBodyBytes` accepts 1..262144 decompressed response bytes (default 65536). Regenerate and ship a host for larger REST responses. Request and escaped reply limits stay unchanged; doctor reports both limits.

### bounded session-cookie persistence

- Native `http.cookieJar.sessionCookieDays` opts into 1–30 days for session cookies across restarts. Off by default; run codegen and rebuild the host. Deadlines never renew on reload; sign-out and account-switch clearing still apply. [Guide](https://getvalence.dev/docs/guides/persistent-sessions/).

### explicit update checks

Document schema-19 bundle.check and bundle.checked, including incompatible offers, coalescing, native policy enforcement and the host rebuild required to opt in. Existing updateReady subscriptions keep their pending-only meaning.

### the cookie jar, for a CSRF-protected API

- **Your own backend** replaces "A session-cookie API is out of scope" with the opt-in that closes it:
  the `http.cookieJar` config, the four refusals `codegen` makes and why each one is a refusal rather
  than a warning, the new `cookie jar` `doctor` row, how the jar treats `Domain`, `Path`, `Max-Age` and
  a session cookie, when it is cleared, why it survives an OTA update, and the one honest sentence about
  what it does and does not grant the page. The header deny-list now notes the mirrored CSRF header.
- **Accounts** lists the jar among what a switch clears, and says that a sign-out clears it even for an
  app that never recorded an account and therefore clears no rows.
- The native-HTTP paragraph in **Bridge**, **Spec**, **Beta**, **Migrating from 0.3** and `llms.txt` no
  longer says there is no cookie jar.

### what happens when the OS kills the WebView

- **Startup diagnostics** gains "Recognise a WebView eviction": the exit-info and logcat captures for a
  renderer killed under memory pressure, why the host process dies with it on Android, the two failures
  it is mistaken for (an ANR, and an lmkd kill of the host itself), and what the host does on a platform
  that reports the loss. It says plainly that 0.4 cannot prevent it on Android, and that an eviction
  during a trial therefore spends one of that release's two strikes — so start rollouts at 10%.
- **The host** gains a short section pointing there, so an adopter reading about the WebView meets the
  limitation rather than discovering it on a cheap phone.
- The home FAQ answers "What happens if the phone runs out of memory?" — the Android limit, where your
  data stands, and that a page killed this way no longer counts against a release.
- `llms.txt` carries the same statement, including the `aw_browser_terminator` line that identifies it.

### native HTTP failures, retirement safety and what a forced update does not promise

### the cookie jar, for a CSRF-protected API

- **Your own backend** documents `E_TIMEOUT` and `E_OFFLINE`, why `E_OFFLINE` deserves a different UI,
  and why a captive portal is not it; that every size refusal names the size and the limit; and that
  `Range` is how a page reads more than 64 KiB. A new section says a session-cookie API needing a
  cookie-paired CSRF token — the default Django and Rails `POST` shape — is out of scope for this method,
  and what to use instead.
- The bridge protocol reference lists both new codes.
- **Bridge** and **Offline tooling** document the `oldest servable bundle` row answering whether a
  servable bundle still *references* a retired method, including the declaration-table trap and what a
  text search cannot prove, and that a deleted mapped test is named rather than reported as an errno.
- **Forcing an update** states three things it did not: `--min-host` does not carry forward and the
  release that drops it warns; a policy has no freshness bound, so a held or cached pointer keeps a
  device on a withdrawn block; and the blocking screen's button is built from the Valence `appId` while
  the Play listing is keyed on the Android `applicationId`, which `doctor`'s new `store listing` row
  compares.
- `llms.txt` carries all of the above.

### custom deep links survive migration

### store-host update policy

- Supporting hosts distinguish an update needing a newer store build from rejected bytes.
- Optional signed `minHost` requires a store upgrade with a native offline-persistent
  screen, preserving rows, pending edits and trial attempts. A newer signed release
  can withdraw it. Older runtimes cannot enforce this policy.
- Revision 17 adds `app.openStore`, fixed to compiled store identity, and nullable
  `requiredBridge` / `minHost` status fields. Regenerate and ship a store host before
  relying on these; existing schemas keep their legacy rejected reason.


Pre-schema-9 custom `link.initial` handlers stay app-owned, including nullable
string returns. The migration and deep-link guides explain which handlers and
event emitters to keep, and when to use the modern `onLink` helper. Shipped
signatures and baselines stay intact; schema-9 built-ins retain strict shape checks.

### a stale generator says so, and the Gradle push wiring is back

The bridge guide gains [a section on why "the package has not shipped this yet" usually means your
tooling is old](/docs/guides/bridge/#the-package-has-not-shipped-this-yet-usually-means-your-tooling-is-old):
a vendored `valence.mjs` older than the runtime generates a real built-in as the app's own method, which
surfaces as a `Missing concrete implementation` build error rather than as "run `create-valence update`".
`codegen` and `doctor` now say so. The local-notifications and capabilities-and-status guides point at it
from the two places adopters hit it — `notify.pendingIds` at schema 16 and `SyncStatus.reason` at 15 —
and `llms.txt` carries the same entry.

The remote-push guide documents the Google services Gradle plugin wiring in full again, in both files it
takes. Making Firebase opt-in removed the example that previously carried it, leaving the instruction to
"apply the Google services Gradle plugin" with nothing to copy. It also records that `hasNotification` is
now a required argument on `ValencePushMessage` for hosts with a custom transport, and why `false` being
the permissive answer makes a default unsafe.

### compact pending notification IDs

Schema 16 adds `notify.pendingIds() -> int[]` for reconciliation when complete notification content exceeds the bridge reply cap. Declare it at `since: 16`, regenerate and ship a store build. Guard with `has()` on older hosts; a failed detailed read is not an empty queue. `notify.pending` retains its fields. No delivery guarantee is added. iOS remains experimental and untested.



### startup timings and named database waits

Native startup reports phase entry, completion and elapsed milliseconds through
the existing logger. Database operations still pending after ten seconds name
their operation and report completion or failure. No schema or app configuration
change is needed; ship an updated Flutter host. These diagnostics preserve retries,
transactions and user data. They provide evidence for a recurrence and do not
establish a cause or fix for earlier Android stalls.

### remote push

### Firebase is an opt-in native package

Core-only Valence hosts no longer depend on Firebase. Remote push hosts must add
`valence_push: ^0.4.0-beta.0`, import `package:valence_push/valence_push.dart` and
replace `ValencePush()` with `createFirebasePush()` after Firebase initialization.
Keep direct Firebase dependencies when importing their APIs. Rebuild the native
host; an OTA cannot install or remove SDKs. Custom transports now exchange
`ValencePushMessage` rather than `RemoteMessage` and preserve `hasNotification`.
The Firebase-specific `ValencePushMessage.fromRemote` constructor is removed;
custom transports construct the provider-neutral record directly.

Bridge schema/signatures, background sync, notification data, caps and consent
rules are unchanged. Local notifications and badges remain core dependencies;
Android desugaring is still needed for local notifications. The core example has
no Firebase dependency, and `VALENCE_PUSH=true` no longer enables it: follow the
remote-push guide to add the native package and initialization. Firebase's iOS
15.0 minimum applies to push hosts. Device delivery still needs a Firebase project;
iOS is experimental and untested. This supersedes the earlier SDK-disclosure
mitigation below. Audit other app dependencies and final binaries independently.

Remote push is opt-in in schema 12: `push.token`, passive/explicit `push.permission`, consuming `push.initial`, `push.received`, `push.tapped` and `push.tokenChanged`. Firebase runs only in configured hosts; exact data-only sync hints use the existing native sync without touching OTA state. Android notification images use FCM background display; foreground messages reach the page. **Device validation is blocked: needs Firebase project. iOS/APNs is experimental and untested.** See [Remote push](/docs/guides/remote-push/).

Firebase dependencies now require iOS 15.0 or later, even with push disabled. Upgrade Runner/extension target settings; iOS remains experimental and untested.

Bridge success and error reply caps now include Unicode separator escaping; oversized errors retain only safe numeric correlation ids.
