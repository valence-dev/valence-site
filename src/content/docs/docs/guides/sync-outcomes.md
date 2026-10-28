---
title: Sync outcomes and partial failures
description: Show honest sync status when a server rejects a request, sends invalid data or completes only part of a run, while keeping local writes safe.
---

`changed: 0` does not prove that data is current. Read `SyncResult.reason` from
`sync.now` or `sync.done` to decide whether the attempted work completed
([data and sync](/docs/guides/data-and-sync/), contracts §5.6).

| Reason | Meaning | Suggested message |
|---|---|---|
| `ok` | Every attempted operation completed, or no sync server is configured | Checked, within the requested scope |
| `busy` | Another sync held the lease; no request was attempted | Check already running |
| `offline` | At least one request had a transport failure | Could not connect |
| `unauthorized` | A request carrying a bearer token received 401 | Sign in again |
| `failed` | A server response or protocol error left a pull or push incomplete, **or a scoped run matched no bucket and attempted nothing** | Could not sync |

HTTP 403, HTTP 500, an anonymous HTTP 401, an invalid response body and invalid
pull ordering all count as `failed`. So does `sync.now({ buckets })` naming only
buckets this host does not have — a typo, or a bucket a newer bundle renamed. It
attempts nothing, so it is not an empty success: it reports `failed`, the host logs
the names it was given, and it writes no outcome at all, leaving whatever the last
real run recorded. That matters because `sync.status()` is what your "sign in again"
banner reads: a scoped call can never turn a refused account into a healthy one. An anonymous 401 never emits `auth.expired`:
there was no token to reject. If failures overlap, the reported reason follows
`unauthorized`, then `offline`, then `failed`, then `ok`. The `offline` flag still
reports transport failure independently.

A run can apply rows before a later request fails. Keep those changes visible;
a positive `changed` count is not proof that the entire run succeeded. Unacknowledged
writes stay queued for retry. `lastSyncedAt` advances only after a successful
unscoped run; a successful bucket-scoped retry does not establish global freshness.

The reasons are an open string set. Treat an unknown reason as incomplete. On an
older host that omits the optional field, show that the outcome is unavailable:

```ts
const result = await call('sync.now');
if (result.reason === 'ok') showChecked();
else if (result.reason == null) showOutcomeUnavailable();
else showCouldNotSync();
```

The `failed` value uses the existing nullable string field. It requires no schema
bump or new codegen shape. Declare `SyncResult.reason` to receive it in generated
types. Older hosts can still report `ok` for these failures; this is not a
capability test for their behavior. See [Login and secrets](/docs/guides/auth/)
for token rejection and [Lifecycle](/docs/guides/lifecycle/) for event handling.

This outcome handling is covered by host and generated-bridge tests. iOS remains
experimental and untested.
