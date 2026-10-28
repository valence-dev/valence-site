## Unreleased - compact pending notification IDs

Schema 16 adds `notify.pendingIds() -> int[]` for reconciliation when complete notification content exceeds the bridge reply cap. Declare it at `since: 16`, regenerate and ship a store build. Guard with `has()` on older hosts; a failed detailed read is not an empty queue. `notify.pending` retains its fields. No delivery guarantee is added. iOS remains experimental and untested.



## Unreleased: startup timings and named database waits

Native startup reports phase entry, completion and elapsed milliseconds through
the existing logger. Database operations still pending after ten seconds name
their operation and report completion or failure. No schema or app configuration
change is needed; ship an updated Flutter host. These diagnostics preserve retries,
transactions and user data. They provide evidence for a recurrence and do not
establish a cause or fix for earlier Android stalls.

## Unreleased - remote push

Remote push is opt-in in schema 12: `push.token`, passive/explicit `push.permission`, consuming `push.initial`, `push.received`, `push.tapped` and `push.tokenChanged`. Firebase runs only in configured hosts; exact data-only sync hints use the existing native sync without touching OTA state. Android notification images use FCM background display; foreground messages reach the page. **Device validation is blocked: needs Firebase project. iOS/APNs is experimental and untested.** See [Remote push](/docs/guides/remote-push/).

Firebase dependencies now require iOS 15.0 or later, even with push disabled. Upgrade Runner/extension target settings; iOS remains experimental and untested.

Bridge success and error reply caps now include Unicode separator escaping; oversized errors retain only safe numeric correlation ids.
