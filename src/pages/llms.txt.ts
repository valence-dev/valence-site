import { getCollection } from 'astro:content';
import type { APIRoute } from 'astro';

import { DESCRIPTION, SITE_NAME, SITE_URL } from '../site.config.mjs';

// llms.txt: a short, linked map of the docs for AI assistants (https://llmstxt.org).
export const GET: APIRoute = async () => {
  const docs = (await getCollection('docs')).sort((a, b) => a.id.localeCompare(b.id));
  const section = (prefix: string) =>
    docs
      .filter((d) => d.id.startsWith(prefix))
      .map((d) => `- [${d.data.title}](${SITE_URL}/${d.id.replace(/\/index$/, '')}/): ${d.data.description ?? ''}`);

  const body = [
    `# ${SITE_NAME}`,
    '',
    'Both doctor entry points check schema/generated bridge agreement, recorded store baselines, verified local OTA bridge requirements, database file names, PEM signing keys in Git and browser/native connection origins. Failures include a fix and exit nonzero. Database adoption requires device evidence; key scanning excludes ignored files and history. See the mechanical doctor section of Offline tooling.',
    '',
    `> ${DESCRIPTION}`,
    '',
    'Valence runs a web app inside a small Flutter host. UI changes ship as signed bundles that phones verify, trial and roll back on their own; data lives in native SQLite and syncs by sequence number. Open source, MIT, in beta.',
    '',
    'Authentication is bring-your-own-token (new in 0.4, schema version 2): the web app logs the user in against its own API and calls auth.setToken, the host keeps the token in the Android Keystore or the iOS Keychain and attaches Authorization: Bearer to every pull and push of a writable bucket — including the background runs the page is not awake for — and a 401 emits the auth.expired event and reports SyncResult.reason "unauthorized". The page can set, replace and clear the token but never read it back, because it lives under the reserved valence. prefix that secure.get refuses. Public read-only buckets stay unauthenticated so a CDN can serve them. Valence is not an identity provider: sessions, refresh and password resets belong to the app’s API.',
    '',
    'The runtime is two published packages, not generated code: **valence** on pub.dev is the whole Flutter host (loopback server and per-launch nonce, the canonical manifest check order, the activation state machine with rollback, the SQLite store and seed import, incremental sync with its lease, strict bridge decoding, the WebView with its navigation lock and Android back gesture), and **@getvalence/bridge** on npm is the whole web client (call, has, on, ready, connect, installShim, inHost, BridgeError). `valence codegen` emits only the app-specific half — the typed method and event tables from bridge.schema.json, the payload types, bridgeDispatch, BridgeEvents, valenceConfig, and a ValenceBuiltins base class that delegates the built-in app.*, data.*, prefs.*, sync.*, secure.*, auth.*, open.external and bundle.* methods to the package — and imports the rest. An app\u2019s main.dart is about twenty lines; an app never vendors or patches either package, because a fix is meant to arrive with `flutter pub upgrade` or `npm update`. Apps built with 0.3, which generated the host into each repo, follow the "Migrating from 0.3" page.',
    '',
    'Platform support: **Android is tested** — every rule in the spec has been built and run on Android devices and emulators. **iOS is experimental and untested**: its paths (App Groups for the home-screen widget, the backup exclusion, rebinding the loopback port on resume, background sync through BGTaskScheduler) are specified and implemented but have never been run, because there is no Apple hardware on the machines Valence is developed on.',
    '',
    'Native HTTP (since 4, following schema-3 batch reads and sync status): http.request calls only exact http.origins origins compiled into the host; adding an origin needs codegen and a store build. The host attaches the stored token, never follows redirects, bounds text bodies and headers, and emits auth.expired for authenticated 401s. Online RPC does not sync records: the Your own backend guide links a dependency-free REST-to-sync adapter with durable USNs, tombstones, pagination and idempotent pushes.',
    'Schema 3 adds data.getMany (500 input keys) and network-free sync.status (outbox operations including deletes, last successful unscoped timestamp, last-attempt offline flag). SyncResult.pending is optional on older hosts. OTA requires.bridge defaults to the recorded store baseline. ota.channel selects the compiled host channel. seedSchemas declares extra seed versions. Generated BridgeHandlersDefaults is opt-in for partial test handlers. The vendored doctor --tests reports missing evidence as WARN and runs mapped unit tests.',
    '',
    'Sync correctness: pull cursors follow returned rows, never push echoes or a later server-head max. Fresh pairs satisfy OTA activation only after complete paginated or static pulls. Database version 2 preserves queued ids and payloads with durable insertion order. Step 7 waits up to five seconds for the lease and retains it through pending publication; GC protects in-flight publications and retries stale snapshots.',
    '',
    'Schema 5 adds a key cursor to data.list (after: the last key of the previous page, resuming strictly after it) and data.count (live rows, optional prefix, no row bodies read). data.list still defaults to 100 rows and clamps at 500, because an unbounded reply kills the WebView; without a cursor a bucket past 500 rows had no complete read at all, and a truncated list is indistinguishable from a short one — a stored key outside the first page reads as a key the device has never held. after is a new parameter on a since-1 method, so has("data.list") cannot gate it: gate on has("data.count"), the sibling method shipped in the same version, because strict decoders reject the unknown field with E_PARAMS. Never gate a grown param on app.info().bridge: that field is the app’s own schema version, which the app numbers itself, so it is already above the built-in version in any app that has added methods of its own and the comparison is true on exactly the hosts that reject the param. A built-in that grows a param always ships alongside a method or event at that version, so a sibling to gate on always exists. A built-in may now grow an optional parameter the same way its returned type may grow an optional field, and the additive-only guard accepts it against a recorded store baseline.',
    '',
    'The database lives at <applicationSupportDirectory>/<databaseName>; host.database names the file and the directory is not configurable. Because 0.3 named no directory, a 0.3 host may have used the application documents directory instead (app_flutter rather than files on Android) — so the host adopts such a database on open, moving the -wal and -shm sidecars with it and the .db last, never overwriting an existing destination, and logging the move. Without it, a documented 0.3 migration silently presented a fresh install to a user whose rows were still on disk. A schema migration takes BEGIN EXCLUSIVE and collides with the WorkManager job the same launch fires, so a locked open is retried, backgroundSync then reports reason "busy" rather than failing the job, Valence.open rethrows because an app with no store cannot start, and a failed open is never cached.',
    'Schema 6 adds lifecycle, connectivity and update status. app.lifecycle carries four states — foreground, background, inactive, detached — mapping Flutter\u2019s five (hidden and paused are both background, because Android delivers both for one backgrounding) and emitting only changes; inactive is the transient state behind a notification shade and is not backgrounded; detached usually never arrives because the engine is tearing down, so persist on background. app.online reports what the OS says about network *interfaces* and is explicitly not reachability — use it to decide whether to try, and SyncResult.reason or sync.status().offline to say whether the last attempt worked. app.state() returns both current values, because a page that mounts after a transition (a cold start from a notification tap, the reload an applied OTA does) would otherwise learn nothing until the next one. sync.done carries the whole SyncResult after every completed run the host made on its own, changed: 0, busy and unauthorized included, emitted after sync.changed for the same run; sync.changed alone could never update a freshness line, because most runs move nothing. bundle.status() returns serving, pending, trial, reason, offered and checkedAt without starting a request, and reason is a closed set: idle, unconfigured, uptodate, rollout, bad, offline, rejected, toobig, waitingForData, busy, ready. rejected means a published release is unservable on every device and deserves an alert; waitingForData is a healthy state that can last days on an offline device and is what four hosts mistook for "no update". A page must treat an unrecognised reason as "no update right now", never an error. bundle.updateReady is the push signal that pairs with bundle.status and fires for every bundle that becomes pending, not only one released with --urgent: applyUpdate has never required urgent, and polling on resume races the update check, which finishes a few hundred milliseconds after the read, so a page that only polls hears about an update one resume late. Read bundle.status() on mount and re-read it on bundle.updateReady. urgent is the release asking to be offered mid-session and does not control the event. A step-7 stop caused by the app’s own dataSizeCap reports toobig, including when the cap runs out inside a pair’s pull rather than before it. has() answers for an event name as well as a method name, because on() for an event the host has never heard of subscribes and then silently never fires — harmless for the listener, not harmless for the feature behind it — so gate the feature rather than the subscription; on the web has() is false for every event, since no host is there to emit one, and an unknown name is false rather than a throw.',
    '',
    '## Getting started',
    ...section('docs/getting-started/'),
    '',
    'Adaptive layout (contracts §4.7): ValenceApp publishes logical system-bar/cutout insets as --valence-inset-top/right/bottom/left, refreshed on load, rotation, resize and resume. The WebView resizes for the keyboard. Android native textZoom follows system font size; do not double-scale CSS. AppInfo may add fontScale: num?; schema 7 adds app.appearance (darkMode, highContrast, reducedMotion). Subscribe before ready(). Semantic HTML and TalkBack tests belong to each app. iOS root-font scaling is experimental and untested.',
    '',
    '## Guides',
    'Runtime host widget coverage is documented in Testing the host widget: the real ValenceApp with a stub native WebView, signed bundles, SQLite and a loopback socket. It covers startup/resume, navigation, nonce forwarding, event buffering, ready timing and disposal; it does not replace Android device evidence or verify iOS.',
    ...section('docs/guides/'),
    '',
    '## Reference',
    ...section('docs/reference/'),
    '',
    '## Optional',
    `- [Full documentation as one text file](${SITE_URL}/llms-full.txt)`,
    `- [Privacy policy](${SITE_URL}/privacy/)`,
    '',
  ].join('\n');

  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
