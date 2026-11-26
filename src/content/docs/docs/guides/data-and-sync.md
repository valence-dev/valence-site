---
title: Data and sync guide
description: How Valence keeps data in native SQLite, seeds it from the app, pulls changes by sequence number and pushes local edits with an outbox.
sidebar:
  order: 4
---

Valence stores data in native SQLite behind the bridge, not in the WebView. That is what makes the first launch work in airplane mode, and what lets a correction to bundled data ship without an app release.

## The model

Data is organised into **buckets**: named collections of key-value rows. Each row has a string key, a JSON value, and an **update sequence number** (`usn`) assigned by the server. A higher `usn` means a newer row.

```sql
CREATE TABLE kv (bucket TEXT NOT NULL, schema INTEGER NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL,
                 usn INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (bucket, schema, key)) WITHOUT ROWID;
CREATE TABLE bucket (name TEXT NOT NULL, schema INTEGER NOT NULL, max_usn INTEGER NOT NULL, synced_at INTEGER,
                     PRIMARY KEY (name, schema));
CREATE TABLE outbox (ordinal INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, bucket TEXT NOT NULL, key TEXT NOT NULL, value TEXT,
                     deleted INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE prefs (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE cache (bucket TEXT NOT NULL, schema INTEGER NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL,
                    PRIMARY KEY (bucket, schema, key)) WITHOUT ROWID;
```

The database uses WAL mode with a 5-second busy timeout, and migrations are append-only. Two things about opening it that cost every one of our beta testers a device cycle:

```dart
// Both pragmas return a row, so they go through rawQuery. Android's SQLiteDatabase
// refuses a row-returning statement via execSQL, and execute() kills the first launch.
onConfigure: (db) async {
  await db.rawQuery('PRAGMA journal_mode = WAL');
  await db.rawQuery('PRAGMA busy_timeout = 5000');
},
```

- **Use `rawQuery`, not `execute`.** `execute` throws `Queries can be performed using SQLiteDatabase query or rawQuery methods only` on Android, before any UI. `sqflite_common_ffi` — the factory `flutter test` uses — accepts `execute`, so unit tests cannot catch this. Only a run on a device or emulator can.
- **Never close the database.** sqflite registers open databases by path inside the platform plugin, not per isolate, so a `close()` in a background sync or in a widget's `dispose()` invalidates the handle the UI holds and the next bridge call fails with `database_closed`. Open it once, share one store instance between the UI and the background entry point, and let the process own it.

There are two kinds of bucket:

| Kind | In config | Schema | Written by |
|---|---|---|---|
| **Read-only** | Listed in `data` with a schema number | May change, per version | Server history; optional compiled `cache` grant permits disposable page overlays |
| **Writable** | Listed in `writable` | Always `1`, never changes | The user, then pushed to the server |

A bucket cannot be both. `valence` refuses a config that lists a bucket in `data` and `writable`.

```json
{
  "data": { "schedule": 2 },
  "writable": ["notes"]
}
```

## Seed the first launch

The app ships with `seed.db`, so every screen has data before the phone has ever been online. Apple guideline 4.2.3(ii) asks you to disclose the size and prompt users if an app needs a download to work on first launch. A seed avoids the download altogether.

**Starter rows go in a read-only bucket.** `valence seed` only seeds read-only buckets in `data`. A bucket listed in `writable` cannot be seeded — `seed` fails with `schema 1 does not match a declared schema for data.items` — and a bucket cannot be both. So put starter and reference rows (categories, for example) in a read-only seeded bucket, and the user's own rows in a writable bucket that starts empty.

Write one JSON file per bucket, named after the bucket:

```json
{
  "schema": 2,
  "rows": [
    { "k": "day-1", "v": { "sessions": [] }, "u": 1240, "d": 0 },
    { "k": "day-2", "v": { "sessions": [] }, "u": 1239, "d": 0 }
  ]
}
```

Each row needs a string `k`, a value `v`, an integer `u` of at least 1, and an optional tombstone flag `d`. Then build the seed:

```sh
node valence/valence.mjs seed --from ./seed-data
```

- The schema in each file must equal the bucket's number in `valence.config.json` `data`.
- The build is **atomic**: on any error the previous `seed.db` stays untouched.
- A bucket in `data` with no seed file produces a warning. It stays empty until the first online sync — and **that is not only a first-launch inconvenience**. A bundle whose `requires.data` names a pair the phone does not hold cannot activate until the updater pulls it (step 7), and ordinary sync only pulls the pairs the *active* bundle reads, which do not include the new one. So an unseeded new bucket is the same deadlock as a schema bump, and step 7's pull is what breaks it. Offline phones wait, by design.

On first launch, and after a host upgrade, the host attaches the seed and copies the rows whose `usn` is above the local `max_usn` for each `(bucket, schema)` pair. Count the copied rows with `SELECT changes()`: sqflite's `rawInsert` returns a last-insert-rowid, which is meaningless on the `WITHOUT ROWID` table above, so a log line built from it reports 1 for a seed of thousands and looks like a failure.

**A seeded pair does not count as synced.** `requires.data` (below) is satisfied only by a pair that has actually been pulled — `synced_at` is null after a seed — because the point of the gate is that the server has rows at that schema. An offline-first app is unaffected in practice: its first bundle is the built-in one, and it ships with the seed that matches.

Seed completion markers retry database locks without repeating the row import. Logs distinguish
rows that imported from a marker that could not be recorded. [Seed recovery and log meanings](/docs/guides/seed-recovery/).

## Pull: everything after update 1234

```
GET {SYNC_BASE}/{bucket}?since={max_usn}&schema={n}&limit=500
```

```json
{
  "bucket": "schedule",
  "schema": 2,
  "rows": [{ "k": "day-1", "v": { "sessions": [] }, "u": 1241, "d": 0 }],
  "max": 1242,
  "more": false
}
```

- Rows arrive in ascending `usn` order.
- The host applies each page in **one transaction**, moves `max_usn` to the last row's `u`, and loops while `more` is true. A dropped connection never leaves half a page.
- A row with `d: 1` is a tombstone, so the host marks it deleted. `max_usn` only moves forward.
  **A tombstone replaces the row's value; it does not remove the row.** The key stays in `kv` with
  `deleted = 1` and a `null` value, `data.get` and `data.list` skip it, and `data.count` does not count
  it. Nothing ever collects the markers: the only things that delete from `kv` are dropping a
  bucket/schema pair outright and the account-switch clear of a *writable* bucket. So a tombstone
  reclaims whatever the value was worth and never the key. Worth knowing before you plan retention
  around it — see [How big a read-only bucket gets](#how-big-a-read-only-bucket-gets).
- Rows whose key has pending outbox entries are skipped: the local write wins until the server acknowledges it.
- **A correction to bundled data is just a row with a higher `usn`.** There is no separate patch system.

Writable buckets send `Authorization: Bearer <token>`, from the token the page gave the host with `auth.setToken` — public read-only buckets send no header at all, so a CDN can serve them. A 401 fires `auth.expired` and makes the run report `reason: "unauthorized"`. See [Login and secrets](/docs/guides/auth/).

### No backend: static chunks

For public, read-only buckets you can skip the server. Publish `{SYNC_BASE}/{bucket}/v{schema}/index.json`:

```json
[{ "from": 1, "to": 500, "file": "c-0001.json.gz" }, { "from": 501, "to": 1242, "file": "c-0002.json.gz" }]
```

Each chunk has the same `rows` shape as a pull response. The host fetches only the chunks whose `to` is above its `max_usn`.

## Push: local-first writes

`data.put` writes the `kv` row immediately with `usn = -1` and adds an `outbox` row, **in one transaction**. The UI sees its own write at once, online or not.

- **`data.put` with a null value deletes the row.** The host writes a tombstone and pushes `d: 1`. There is no separate delete method, and no way to store a literal JSON `null` as a value.
- **`usn = -1` is visible to the web app** and means "written locally, not yet acknowledged". `data.list` returns each row's `usn`, so a count of rows with `usn < 0` is a reasonable "unsynced" badge today — with the caveat that a pending *delete* leaves no row to count.

```
POST {SYNC_BASE}/{bucket}/push
{"ops": [{"id": "<uuid>", "k": "n1", "v": {"text": "hi"}, "d": 0}]}
```

```json
{"acked": ["<uuid>"], "rows": [{"k": "n1", "v": {"text": "hi"}, "u": 1301, "d": 0}]}
```

- Push is idempotent by op `id`.
- The server assigns the `usn` and echoes the rows back.
- The host deletes the acknowledged outbox rows, then applies the echoed rows, **except for keys that still have outbox entries**. A newer local edit waits for its own acknowledgement.
- The server keeps the **last write per key**, in arrival order. There are no CRDTs. If your app needs collaborative editing, that is a different product.
- Push is only for user-scoped, writable buckets.
- **A writable bucket is pulled as well as pushed**, at schema 1. It can never appear in a bundle's `requires.data` — that field is only for read-only schema co-versioning — so a host that pulls only the pairs `requires.data` names leaves user data **push-only**: a second device never sees a row, and a reinstall comes back empty. The pull happens before the push in the same run, so the outbox is what protects a write that has not been acknowledged yet.

A retried op `id` (an ID the server has already seen) is acknowledged again, gets no new `usn`, and must echo the key's **current winning row**, not the row as it was when that op first landed. Keep the op-id record durable across server restarts so a retry cannot become a second write.

After a lost push reply, the phone's own pull skipped that key while its write was still queued and moved its cursor past another device's newer write. Echoing the old row on retry leaves the phone stale for good, because its pull cursor has already passed the newer write.

### Two devices writing the same thing

Last-writer-wins is per key, and **the loser is never told**. If device A writes 4, syncs, then device B writes 7, A's next pull applies 7 over its own row with no record that it ever said 4. The outbox protects a local write only until the server acknowledges it.

So if two people can touch the same record, **put the writer in the key** rather than letting them collide:

```
counts/<sessionId>:<sku>:<deviceId>     not     counts/<sessionId>:<sku>
```

Nothing is overwritten, and a review screen can show both numbers side by side and let a human decide. The cost is one row per writer per record, so use a key the app can enumerate.

### Buckets are key-value, and that is the whole query language

`data.get(bucket, key)`, `data.getMany(bucket, keys)`, `data.list(bucket, prefix?, limit?, after?)` and `data.count(bucket, prefix?)` are it. There is no filter, no predicate, no secondary index, and no ordering other than by key. The rows are in SQLite and SQLite could answer almost anything about them instantly, but nothing on the bridge can express the question — deliberately, because arbitrary SQL from an untrusted page would undo the whole trust boundary.

For an offline-first framework that is the single most important design constraint to know up front, so: **a second access path is your app's job, and the way to build one is to precompute the answer into a key.**

```
plants/slug-of-every-species      the records themselves
idx/f:cats:safe                   ["monstera", "calathea", …]   one row, built at build time
idx/f:lowlight                    [...]
```

The page reads one filter row and intersects client-side, which is one round trip for any filter however many records it names. Keeping the index in its own bucket is what makes it cheap to improve: those rows arrive as ordinary sync rows at a `usn` above the seed's top, with no schema bump on the records bucket and no new pair to gate an update on.

This works because the data is read-only and you build it. For a **writable** bucket there is nowhere to precompute — "which of my plants need water this week" is per user and changes as they type — so the UI lists what it needs and filters in JavaScript, against `data.list`'s cap of 500 rows per call. Design the keys so a prefix gets you a page worth of rows: `shelf/<room>/<plant>` beats `shelf/<uuid>`.

### How big a read-only bucket gets

**A read-only bucket's size is the publisher's problem, and a tombstone is the only instrument.** Worth
planning before you publish, because a rolling window grows without limit by default: publish a week of
data a week for a thousand places and the devices holding it pass a hundred thousand rows in a year,
however little of it the UI shows.

There is deliberately no device-side lever. `data.put(bucket, key, null)` on a non-writable bucket is
`E_DENIED` — a page must not be able to edit public data — and there is no `data.prune`, no per-bucket
TTL and no "keep the newest N keys". Even if a page could delete a row, the next pull would bring it
back: the cursor is a sequence number and the row sits below it.

So retention is something **you publish**. Emit a tombstone (`d: 1`) for each expired key, at a `usn`
above the device's cursor, and every device applies it on its next pull. That costs one `usn` per
expired row and is pulled by every device, so expire in batches rather than continuously, and remember
from [Pull](#pull-everything-after-update-1234) that a tombstone reclaims the value and keeps the key —
the floor is one row per key you have ever published, for as long as the bucket exists.

If the bucket's whole shape changes, the cheaper instrument is a schema bump: a new `(bucket, schema)`
pair starts empty and the old pair is dropped outright, which is the one path that does remove rows.

### Knowing a sync happened

`sync.changed` fires with the buckets a run moved, which is what a refetch wants. It is silent when a
run moved nothing, and most runs move nothing — so a "last synced" line built on it alone goes stale
while the host is working perfectly.

`sync.done` (since 6) carries the whole `SyncResult` after **every** completed run the host made on its
own, `changed: 0` included, along with the runs that were blocked by another sync (`reason: "busy"`) or
rejected with a 401 (`"unauthorized"`). The two are ordered: `sync.changed` first, so the data is
refetched, then `sync.done`.

```ts
on('sync.changed', ({ buckets }) => refetch(buckets));
on('sync.done', ({ result }) => setFreshness(result));
```

Pair it with `app.online` rather than replacing one with the other: connectivity says whether to *try*,
`SyncResult.reason` says whether the last attempt *worked*. [Lifecycle, connectivity and
updates](/docs/guides/lifecycle/) is the full story.

### Reading a bucket bigger than 500 rows

`data.list` caps each call at 500 rows ([and why](/docs/reference/bridge-protocol/#message-size)). **Page with `after`:** pass the last key you got back, and the next call resumes strictly after it.

```ts
async function all(bucket: string, prefix?: string) {
  const rows = [];
  for (let after: string | undefined; ; ) {
    const page = await call('data.list', { bucket, prefix, limit: 500, after });
    if (!page.length) return rows;
    rows.push(...page);
    after = page[page.length - 1].key;
  }
}
```

**Do this rather than relying on the default.** A `data.list` with no `limit` returns 100 rows, and a truncated list looks exactly like a short one — no error, no flag, no count. The failure that follows is not "the list is short": a stored key that falls outside the first page reads as a key the device has never heard of. One test app showed a first-run location chooser to a device configured for days, because the user's saved place was row 600 of 912.

A prefix is not a substitute. Real key spaces are not evenly distributed — those 912 keys were GeoNames ids, and the prefix `np-1` covered about 900 of them.

**`data.count(bucket, prefix?)`** answers "how many does this device hold?" and "is this key space empty?" with one indexed count, instead of paging every row's JSON to find out. Live rows only: a pending delete is not counted.

:::caution[`after` needs a bridge-5 host, and `has('data.list')` cannot tell you]
`after` is a new *parameter* on a method that has existed since version 1, so `has('data.list')` is true on a host that will reject it — the generated decoders are strict, and an unknown field is `E_PARAMS`. Gate on `has('data.count')`, the sibling method that ships in the same version:

```ts
const paged = has('data.count');
const places = paged ? await all('places') : await call('data.list', { bucket: 'places', limit: 500 });
```

**Do not gate on `app.info().bridge >= 5`.** `bridge` is your app's *own* schema `version` — the number at the top of `bridge.schema.json` that you bump yourself — not a Valence capability number. A generated project does not start at 1: it starts at the template's revision (around 20, with the built-ins already declared), and each method of your own takes a `since` above that. An app whose own schema reached version 6 before `after` existed passes the comparison on every host it has ever shipped, including the ones that answer `E_PARAMS`. A test app took this gate at schema 6 and released a bundle that threw on its whole installed base. Gate on the sibling name with `has()` instead.
:::

## Schema versions and the UI

A read-only bucket is stored per `(bucket, schema)`. A schema change never rewrites rows in place, so a UI and its data move together.

- Before an update can become pending, **the updater pulls** every `(bucket, schema)` pair listed in the manifest's `requires.data` that the phone does not have yet, from that pair's own `max_usn` (0 the first time, never a hard-coded `since = 0`). That covers a bumped schema and a **brand-new bucket** in the same sentence. If the phone is offline, the update waits and logs the pair it is waiting for. [Step 7 of the update protocol](/docs/reference/update-protocol/#host-update-algorithm) is the normative text; this list is the reasoning behind it.
- **A phone holds several schemas of one bucket at once during a bump,** and a requirement for either is satisfied by holding it. Track synced pairs as a set of schemas per bucket: a bucket-to-schema map lets v1 hide v2 and the update never becomes pending.
- The bridge resolves `data.get(bucket, ...)` against the schema the **active bundle** requires. A trial that fails and reverts therefore still has the data its old UI expects.
- Old pairs are deleted by garbage collection only once no kept manifest requires them.
- Your server must keep serving every schema version that a live bundle still requires.

To change a read-only bucket's shape: bump its number in `data`, publish the new rows at the new schema, and release a bundle that reads them.

**Do not re-run `valence seed` while a bump is in flight.** `data` in the config does double duty — it is both what the current web build requires and what `seed` validates the seed files against — so the moment you bump it, `seed` refuses the seed that is actually in the field at the old schema. The seed in the shipped APK is still correct, and the new pair arrives by sync, so leave both alone until the next store release moves them together. Nothing checks this for you yet; write it down in your repo. Writable buckets cannot change schema. Their JSON may only gain optional fields, and the server migrates on read.

## When sync runs

On UI start, on resume, when connectivity returns, when the web app calls `sync.now`, and periodically in the background. [Host-owned background scheduling](/docs/guides/host/#background-work) is best effort: Android's 15 minutes is the minimum repeat interval, and runs can be delayed or skipped. It gives no freshness deadline. The background isolate shares the UI's database handle, so both go through one store instance and neither closes it (see [the model](#the-model)). Only **one sync runs at a time**, across the UI and background isolates. The lease below serialises *syncs*; it says nothing about database lifetimes. A lease row in `prefs` guards it: it is held for at most 2 minutes, renewed after every applied page, and a lease timestamp **at least those 2 minutes ahead** counts as expired — a clock that moved backwards must not park sync for as long as it stays behind. A row the *current* process wrote is held while its timestamp is less than two minutes on either side of "now"; at either two-minute boundary it is recoverable. A matching PID identifies a sibling isolate, so a small clock rollback does not take its live lease away. A lease recorded by **another process** is expired too, whatever its timestamp says — the lease only ever separates isolates of one process, so a foreign owner means a launch that crashed or was force-stopped, and waiting out its two minutes would block every sync of the launch that replaced it.

The lease also records **what kind of run holds it** — `foreground`, `background` or `push` — and `sync.status()` reports that alongside how long it has been held, so a `busy` reply is something you can act on rather than only observe. See [who is holding the lease](/docs/guides/sync-outcomes/#busy-finding-out-who-is-holding-the-lease).

**`sync.now` tells you whether the run completed.** `SyncResult.reason` is `"busy"` when the lease blocked it, `"offline"` when a request had a transport failure, `"unauthorized"` when the server rejected a bearer token, `"failed"` when a server response or protocol error left work incomplete, and `"ok"` when every attempted operation completed (or no sync server is configured). An anonymous 401 is `failed`, not an expired login. If failures overlap, precedence is `unauthorized`, `offline`, `failed`, `ok`. It is an **open set**: compare against `"ok"` and treat anything else as incomplete. Partial row changes are retained, and unacknowledged writes stay queued; a positive `changed` count is not proof of success. Use `reason` for freshness and keep `offline` for transport status. On resume, the host compares each bucket's `max_usn` with what the page last saw and emits `sync.changed` for the buckets that moved. [Sync outcomes](/docs/guides/sync-outcomes/) covers retry and timestamp semantics.

## Next

- [Testing OTA and sync locally](/docs/guides/local-testing/)
- [Releasing](/docs/guides/releasing/)
- [Configuration reference](/docs/reference/config/)

## Existing APIs in 0.4

[Your own backend](/docs/guides/your-backend/) documents `http.request` (since 4; version 3 provides batch reads and sync status), its generated `HttpResponse {status, headers, body}`, and the reference REST sync adapter. Regenerate and ship a store build for the new method and compiled `http.origins` origins; guard calls on older hosts with `has()`. The host attaches the stored auth token, returns redirects without following them, caps request bodies at 64 KiB, decompressed response bodies at compiled http.maxBodyBytes (default 65536, range 1..262144), and headers at 16 KiB, and applies a 20-second deadline. An authenticated 401 also emits `auth.expired` once per request. Native HTTP is online RPC; offline records still need SQLite and the sync protocol. Android is tested; iOS is experimental and untested.
## Batch reads and pending operations

Use `data.getMany` for an index-driven view: one bridge message replaces one per key (roughly 15 ms per round trip in the test-app emulator measurement, not a guarantee). `sync.status` counts outbox operations, including deletes and repeated edits. Its timestamp is the last successful unscoped sync and its offline flag describes the last attempt, not connectivity. Both are schema-3 methods. [Usage and multi-schema seeds](/docs/guides/offline-tooling/).

## Complete pulls and ordered writes

The pull cursor advances to the last returned row, even when response `max` names a later server head. A push echo updates its row and clears acknowledged operations; it never advances the pull cursor. This keeps changes from other devices reachable.

A fresh pair becomes eligible for OTA activation only after a valid final page or every selected static chunk. A network failure, HTTP error, malformed page, non-progressing page or byte-budget stop preserves page progress without claiming completion. The next check resumes from that progress. Previously completed pairs keep their completion history during incremental refreshes.

Outbox operations use a durable insertion ordinal rather than timestamps and random IDs. The database-version-2 upgrade copies legacy pending operations in their stored insertion order and preserves their ids, payloads and deletes. New writes keep that order even after a clock change or VACUUM. User data and bucket cursors stay in place.

These fixes prevent new cursor omissions. If an older host already skipped records and stored a later cursor, republish the affected records with higher USNs or provide a new read-only schema. Deleting the device database would also discard unsent user edits.

## Push as a sync hint

Remote push is opt-in in schema 12: `push.token`, passive/explicit `push.permission`, consuming `push.initial`, `push.received`, `push.tapped` and `push.tokenChanged`. Install the optional `valence_push` package and pass `createFirebasePush()` after Firebase initialization; core-only hosts do not include Firebase. Exact data-only sync hints use the existing native sync without touching OTA state. Android notification images use FCM background display; foreground messages reach the page. **Remote push (FCM) was built and run on Android, end to end. That covers foreground, background, killed-process sync, notification taps and image notifications. Token rotation has not been observed yet. iOS/APNs is experimental and untested.** See [Remote push](/docs/guides/remote-push/) for the required native setup, top-level background callback, images and test checklist.

Schema 15 adds nullable builtins, persisted sync reason and signed pending urgency. [Capability revisions and durable status](/docs/guides/capabilities-and-status/) explains the schema opt-in, older-host fallbacks and scope limits.

A failed HTTP or protocol response reports `reason: "failed"`; a 401 means `unauthorized` only when that request carried a bearer token. [Sync outcomes](/docs/guides/sync-outcomes/) covers partial changes, retries and freshness.

## Keep selected REST responses offline

For APIs that do not speak the sync protocol, revision-18 `data.cache` stores
selected JSON values in a separate local overlay. A store-compiled `cache`
bucket grant is required. Reads merge it with server rows; pulls replace it.
It never creates an outbox operation, advances sync freshness or proves OTA data
readiness. New declarations use `since >= max(18, shipped store schema version + 1)`;
preserve an already-shipped declaration. Cache-enabled buckets are still pulled
when sync is configured: serve a valid empty page/index for an empty bucket,
not a 404, which makes the run incomplete. Nothing bounds a granted bucket but your own
pruning: one value is capped at 64 KiB and the row count, total bytes and age are not.
[Setup and lifetimes](/docs/guides/rest-cache/).
