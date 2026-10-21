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
    '## Getting started',
    ...section('docs/getting-started/'),
    '',
    'Adaptive layout (contracts §4.6): ValenceApp publishes logical system-bar/cutout insets as --valence-inset-top/right/bottom/left, refreshed on load, rotation, resize and resume. The WebView resizes for the keyboard. Android native textZoom follows system font size; do not double-scale CSS. AppInfo may add fontScale: num?; schema 5 adds app.appearance (darkMode, highContrast, reducedMotion). Subscribe before ready(). Semantic HTML and TalkBack tests belong to each app. iOS root-font scaling is experimental and untested.',
    '',
    '## Guides',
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
