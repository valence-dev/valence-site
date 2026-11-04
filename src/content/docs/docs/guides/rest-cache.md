---
title: Cache REST responses offline
description: Keep selected REST responses in native SQLite with a compiled bucket grant, disposable overlays and safe account and schema lifetimes.
sidebar:
  order: 4.2
---

`http.request` fetches from an existing API. Revision 18 adds `data.cache` to keep
chosen JSON values in native SQLite for the next offline launch (contracts §5.5.1).
This is disposable data. Keep user edits in writable buckets with `data.put`.

Enable a bucket in the **store build**:

```json
{
  "data": { "days": 1 },
  "cache": ["days"],
  "http": { "origins": ["https://api.example.com"] }
}
```

Declare the new method in your app's bridge schema. **18 is the revision the name was
reserved in, not the number most apps write.** The number to declare is
`max(18, your next schema version)`: 18 only if your last store build's schema version
was below it, and otherwise one above that baseline, with `version` raised to match.
`valence codegen` does the arithmetic for you and refuses anything lower, naming the
number — so if it says `declare 20`, declare 20 and never lower it again.

```json
"data.cache": {
  "since": 18,
  "params": { "bucket": "string", "key": "string", "value": "json?" },
  "returns": "void"
}
```

**A cache-enabled bucket is still a data bucket, so it is still pulled.** The grant adds
an overlay; it does not take the bucket out of `data`. Every declared bucket is requested
on every sync, so a bucket you declared purely to hold REST overlays will ask your sync
server for rows it is never going to have — and a backend that answers `404 unknown
bucket`, which is a reasonable answer to that question, **fails the run, not just that
bucket.** Any non-200 pull makes the result `reason: "failed"` and stops
`lastSyncedAt` advancing, so every page reading `sync.status` is told the sync failed —
permanently, on an app whose data is otherwise fine. The other buckets' rows still arrive.
Serve overlay-only buckets as an empty page instead:

```json
{ "rows": [], "max": 0, "more": false }
```

So adopting the REST cache is a change on your sync server as well as in your config. The
reference REST-to-sync adapter in the repo serves its one bucket and answers 404 for every
other name on purpose — an unknown bucket is usually a typo — so add your overlay-only
buckets to it as you would to any backend.

Regenerate and ship the native host. An OTA cannot add the compiled grant. Removing a grant in a store build
clears that bucket's retained overlays before native startup exposes reads;
underlying server rows, cursors and pending writes remain intact.
Import the app's generated bridge:

```ts
import { call, has } from './bridge.g';

if (has('data.cache')) {
  const response = await call('http.request', {
    url: 'https://api.example.com/day/2026-11-01',
  });
  if (response.status === 200) {
    await call('data.cache', {
      bucket: 'days', key: '2026-11-01', value: JSON.parse(response.body),
    });
  }
}
const day = await call('data.get', { bucket: 'days', key: '2026-11-01' });
```

Read SQLite first for an immediate offline paint, then refresh online. Validate
the API payload before caching it. Handle transport failures by retaining the
previous value. One encoded JSON value may occupy at most 65,536 UTF-8 bytes;
larger values fail `E_TOO_LARGE` without replacing the previous value. The page
must prune stale keys using `data.cache({bucket, key, value: null})`; there is no
automatic TTL or total cache quota. Null removes the overlay and reveals any
server row underneath. There is no literal-null cache value.

`data.list`, `getMany`, `get` and `count` combine cached and synced rows with one
row per key. Cache wins until a pull or seed import replaces that key, including
with a tombstone. Other keys survive. Key pagination and prefix filters span
both sources; concurrent writes are not a multi-page snapshot. List/batch rows
identify cache values with `usn: -2` (local-only). `-1` still means an unsent user
write. Cache values are page-supplied and must not be treated as authenticated
server records by native code. Use the underlying `kv` table for server provenance,
or a bucket without a cache grant.

Caching sends no network request, queues nothing, emits no sync event and changes
no sync cursor, outcome or freshness. Await the write and refetch. `sync.status`
describes server sync, not REST freshness. Cache-only data never satisfies the
OTA updater's synced-pair gate. For an API-only app, keep the bucket schema stable;
an OTA requiring a new schema still needs the normal sync readiness protocol.

A new data schema starts with no cached values. Old-schema values remain for
rollback until ordinary post-commit garbage collection removes that pair.

**A bundle that fails its trial takes every cached value with it.** The host drops
the whole cache on each of the two strikes, because one strike already puts the last
good bundle back on screen. The reason is that a cache key is not versioned by
anything a rollback moves: `requires.data` is the *bucket* schema, and a release
that changes the shape of a REST payload it caches normally leaves that alone — so
the same bucket, schema and key would hand the reverted bundle the failed one's
shape, through a read that prefers the cached value over the server row. Your
server rows, cursors and queued writes are untouched; the cache costs a refetch,
which is what makes it disposable. The schema-bump sentence above is the other
case: there the old schema's values are still the right shape for the bundle being
reverted to. **The failing page cannot refill it on the way out:** dropping the cache is
one step of a rollback whose other steps are asynchronous, and the failed bundle's page is
still on screen and still able to call the bridge through all of them — so from just before
the drop until the document *that rollback asked for* starts, `data.cache` fails `E_DENIED`
and says why. Not merely until the next page load: the failed page can navigate itself, and
a rollback whose own reload fails leaves the cache closed rather than open. A REST response
that lands in that window is simply not cached; the page that replaces it fetches again.
Recorded account switch/sign-out clears **all** cached values alongside writable
rows, and emits `sync.changed` for cache-enabled buckets. A refused `E_PENDING`
switch leaves them intact; refresh and first account adoption preserve them.
Record account IDs for account data, and discard responses from fetches started
under a previous account. Writes during a transition fail `E_INTERNAL`.

Unknown buckets and dot-segment keys fail `E_PARAMS`. Writable buckets and buckets
without the compiled cache grant fail `E_DENIED`. Android device acceptance for
this addition is recorded separately from unit checks; iOS remains experimental
and untested.
