---
title: Update protocol
description: The host update algorithm and the activation state machine that tries a new bundle as a trial, commits it on ready(), and rolls back on failure.
sidebar:
  order: 4
---

This page is the behaviour every host must implement. It is the normative description of how a phone takes an update and how it recovers from a bad one.

## Host update algorithm

Run it on UI start, on resume, every 30 minutes in the foreground, and on a live-interface connectivity report while the UI is foregrounded. Wi-Fi/cellular handovers count too. Concurrent checks coalesce; data pulls retain the bounded sync lease. Background connectivity reports sync only and leave the update check to resume. **Never block the first paint on it.** Debug live development still suppresses signed update checks. See [Update checks after reconnect](/docs/guides/update-reconnect/).

1. **Fetch the pointer** (5 second timeout) and decode it strictly.
   - If `pointer.seq < state.pending`, drop `pending`: the release was pulled.
   - If `pointer.seq <= current`, or it is in `bad`, or `pointer.seq <= state.pending`, or `pointer.seq <= state.trial`, stop.
   - **`trial` belongs in that list.** A trial is above `current` and has not committed yet, so without this guard the 30-minute check re-downloads the bundle that is on screen right now and makes it pending again. That stale `pending` then either survives the commit and re-trials a bundle already running, or survives the two-strike `bad` marking and resurrects a bundle this phone has already rejected.
2. **Rollout gate.** `fnv1a32(installId + ":" + seq) % 100 < rollout`. If it fails, stop. `installId` is a random UUID created on first launch. Never use a device id.
3. **Fetch** `manifests/<seq>.json` (at most 1 MB) and its `.sig`.
4. **Run checks 1 to 6** of the [canonical order](/docs/reference/manifest/#canonical-check-order). Any failure means stop and log. Never retry the same `seq` within the run.
   - **Check 5 is the bridge version plus the *shape* of `requires.data`** — every key a known read-only bucket name matching an explicit pattern, no key naming a writable bucket, every value a positive integer. Whether those pairs are *present* is step 7's job. A host that rejects here for a pair it does not hold never reaches step 7, and the update parks for ever with nothing logged. The name check matters because step 7 interpolates these keys into a sync URL.
5. **Check the total size.** If the files not already in the content-addressed store add up to more than the app's cap (default 50 MB), stop.
6. **Download each missing file** to a temporary name, verify its sha256 and size (check 7), then rename it to `cas/<hash>`.
7. **Data requirements — the updater *pulls* here. This is not a passive check.**
   - **Take the sync lease first.** This is a second sync path on the same triggers as the ordinary one, so without the lease a host runs two concurrent syncs over the same `(bucket, schema)`: interleaved page transactions, racing `max_usn` writes and racing outbox-skip decisions. Renew it after every applied page and retain it through durable step-8 publication. **If the lease is busy, retry every 25 ms for up to five seconds, then stop and log** — the next check retries, and this is not a failure, because the sync holding it was very likely fired by the same trigger.
   - For each `requires.data` `(bucket, schema)` pair the phone does not already hold, pull it from **that pair's own `max_usn`**, which is 0 the first time. Phrased that way it covers both cases: a bumped schema, and a **bucket that is new** and has no version on the phone at all. A new bucket is the worse of the two — with a bump there is at least an older pair and an obvious "fetch the other schema" story, while a new bucket has nothing anywhere and nothing in the algorithm would ever create one. Never a hard-coded `since = 0`: `synced_at` only becomes non-null once a pull completes, so on a flaky link a restart-from-zero re-applies everything it already has on every UI start, every resume and every 30-minute check, for ever.
   - **Budget it like step 5.** Stop and log once this check has applied more than the app's data cap (default 50 MB across all pairs), and back off. A manifest can require many pairs and a pair can be large.
   - **A step 7 written as "make sure the pairs are synced" can never pass.** Ordinary sync pulls only the pairs the **active** bundle reads, which during a bump are the *old* schemas, so a newly required pair has no other route onto the phone. Nothing else in the system will unpark the bundle: `pending` stays `null` for ever and the app silently stops updating — the whole read-only schema-bump feature, disabled, with no user-visible symptom.
   - If a pull fails, or the phone is offline, **stop and log which pair it was waiting for.** The bundle is not pending until its data is there, and an offline phone refusing a bump it cannot read is the property that makes the bump safe.
   - **Track what is synced as a set of schemas per bucket, not a bucket-to-schema map.** During a bump a phone legitimately holds `plants` v1 *and* v2 at once, because the old UI must keep reading v1 for the trial to be reversible. A `Map<String, int>` lets the v1 entry hide the v2 entry, so the bundle still looks unsatisfied after a successful pull.
8. **Make it pending.** Write the manifest and signature, and set `state.pending = seq`, then **emit `bundle.updateReady` with that seq — for every pending bundle, not only an `urgent` one.** The web app may then call `bundle.applyUpdate`, which reloads the UI, or just show its own "an update is ready" line, or ignore it; a bundle nobody applies is served at the next UI start. Emitting is not applying.
   - Gating the event on `urgent` leaves a page with nothing but polling, and polling on resume races this step: the check finds the bundle a few hundred milliseconds after the read, so the page learns about it on the resume *after* the one that found it. `urgent` says the release would like to be offered mid-session; it does not decide whether the event fires.
   - If no page is loaded, the event buffers with the other one-shots and flushes on the next load.

**Every stop above logs its reason.** An update that declines to apply looks exactly like one that failed: the pointer and the manifest are fetched and verified, and then nothing happens while `pending` stays `null`. Steps 2, 5 and 7 stop on a perfectly healthy phone, and step 7 can stay stopped for days, so log which step stopped and what it was waiting for. Without that line, the only way to diagnose a phone that will not take an update is to read the host's source.

## What the first paint costs

Step 1 of the state machine decodes a manifest, verifies an Ed25519 signature and hashes every file not already in the content-addressed store, which is real work in front of the first frame. Two things make that affordable, and neither is obvious:

- **Step 1 is gated on the built-in `seq` being above `current`,** so it is a no-op on every launch after the first launch of a given store build. The hashing happens once per store release, not once per launch.
- **The ordinary launch is the state read, the promotion decision and the bind** — tens of milliseconds, not hundreds. If your host is slower than that, time `installBuiltin`, the UI-start transition and the store open separately before blaming any of them.

What may move off the first-paint path: the update check (never block the first paint on it) and sync. What may not: the promotion decision, because the page that loads has to be the one the state machine chose, and the seed import, because the first launch has to paint *with data* — an empty first screen is what guideline 4.2.3(ii) is about.

**Corruption in the content-addressed store is caught lazily, not at startup.** Nothing re-hashes the store on launch: step 1 skips files already there, and after the first launch of a store build step 1 does not run at all. A file verified at download time can still rot afterwards, so the check belongs where the bytes are used — [the server verifies size and sha256 the first time it serves each file](/docs/guides/host/#the-local-server) for the active manifest, caches that result, and on a mismatch deletes the file so the next update check re-downloads it.

## State file

State lives in `<appSupport>/valence/state.json`. Writes are atomic: write a temporary file, flush, then rename.

```json
{ "installId": "…", "port": 23817, "current": 42, "previous": 41, "pending": 43, "trial": null, "trialFails": 0, "serving": null, "bad": [39], "floor": 40 }
```

| Field | Meaning |
|---|---|
| `current` | The last committed bundle. |
| `previous` | The bundle before it. |
| `pending` | Downloaded and verified, waiting for the next UI start. |
| `trial` | Being tried, not yet confirmed. |
| `trialFails` | How many times the trial has failed. |
| `serving` | The trial's `seq` while it is on screen and unconfirmed, otherwise `null`. |
| `bad` | Bundles marked bad on this phone. |
| `floor` | The high-water mark. It never goes down. |

## State machine

Transitions run when the host widget is about to load a bundle (UI start), **never in `main()` or a background isolate**. iOS background launches and workmanager runs must not consume a trial.

At UI start:

1. **A newer built-in bundle wins.** If the built-in bundle's `seq` is above `current` (a store update shipped it), install it through the same checks, skipping check 3. Set `previous = current` and `current = builtin`, and drop `pending` and `trial` if they are at or below it. Then **schedule garbage collection**: a store release changes the built-in bundle's `requires.data`, which is what pins the oldest read-only pairs on the phone.
   - **If the built-in bundle fails its checks, nothing is promoted.** Log which check failed, leave the rest of the state alone, and never add a built-in bundle to `bad` — it is not a release this phone can decline, and the next store update replaces it. Serve `current` at step 4 if there is one. **Record the refusal** (`state.builtinRefused`) and skip the work until it no longer applies: `current` has not moved, so the step 1 gate is true again on the very next launch and for ever, and without this every launch re-verifies an Ed25519 signature in front of the first frame on an install that is already broken.
     - **Key that record on the manifest bytes *and* the host's own bridge version, not on the seq.** The usual cause below is a check-5 mismatch, and the fix for that is a *host* change — a new binary shipping the **same** built-in bundle, and therefore the same `seq`. Keyed on the seq alone, step 1 skips on the very build made to fix it, and the install stays wedged for ever. A short fingerprint of the two is enough.
     - **Gate on the seq before loading, not after.** Deciding whether to run step 1 needs one field out of the manifest. Verifying first and comparing afterwards puts an asset read, a decode, a signature check and a `stat` per file in front of **every** first frame, for a step that is a no-op after the first launch of a store build.
   - **With no `current`, that install is unrecoverable and has to say so.** This is a fresh install of a broken store build, so there is no bundle to render an error in: show a native error screen naming the failed check. A blank WebView is the worst possible shape, and [guideline 4.2.3(ii)](/docs/guides/store-policy/) is about exactly that.
   - The usual cause is not corruption but a **bridge-version mismatch**: `requires.bridge` on the built-in bundle above the version the host reports at check 5. `bundle --store` stamps `requires.bridge` from the schema while the host reports its own constant, so a host that reports a second, hand-written number refuses its own built-in bundle on first launch. `codegen --check` catches a stale generated constant and `bundle --builtin` compares the two numbers itself, so what is left to go wrong is a host that reports its bridge version from **anywhere but the generated constant** — a second, hand-written field. `verify` cannot see that: "verifies" only ever meant signatures and hashes, never "will run". `/valence doctor` compares the built-in manifest with the generated constant and fails on a mismatch.
   - **An install frozen this way cannot be fixed over the air by default.** An OTA bundle cut from the same schema inherits the same `requires.bridge` and is refused for the same reason, and the CLI will not warn because the baseline now records the new number. Build the hotfix with `--requires-bridge <the version the host actually reports>`, or ship a new store release.
2. **A crashed trial.** If **`trial` is not null** and `serving == trial`, the last UI start showed the trial and the process died before it was confirmed. Count a failure.
   - **The not-null half is load-bearing.** In the ordinary no-trial state both fields are `null`, so a condition written as just `serving == trial` holds on every launch: the host counts a failure each time, reaches two strikes, and marks whatever it is serving bad. Every comparison of `serving` and `trial` on this page carries that guard.
3. **A pending bundle, with no trial.** Promote `pending` only if it is **above `current`, at or above `state.floor`, and not in `bad`**. Then set `trial = pending`, clear `pending` and reset `trialFails` to 0. A `pending` that fails any of the three is dropped and nothing is promoted.
   - `current` and the floor are checked here, and not only at download time, because a pointer can move backwards when a team pulls a release. That can leave a `pending` behind a `current` which a later commit raised, or behind a floor that same commit raised. Check 4 of the canonical order looks at the floor only when the bundle is fetched.
4. **Serve.** If there is a trial, serve it and set `serving = trial`. Otherwise serve `current`, or the built-in bundle if there is none. If that built-in bundle failed step 1's checks, there is nothing left to serve: surface it natively rather than binding the server to a manifest the host has already refused.

### Counting a failure

A failure is counted in exactly one place, and only when there is a trial to count it against. It runs from step 2 or from a ready timeout:

- **if `trial` is null there is nothing to count.** Do nothing, and add nothing to `bad`. A ready timeout on a `current` page means the app is slow, not that a release is bad;
- increment `trialFails` and set `serving = null` — though on the ready-timeout path both have already happened, synchronously, before that path awaited anything (see [the ready timer](#the-ready-timer));
- if `trialFails` reaches **2**, add the trial to `bad`, clear `trial` and `trialFails`, and **drop `pending` if it is at or below the trial's `seq`**;
- otherwise keep the trial, so the next UI start tries it once more. One failure can be a user who opened and closed the app at once.

### `bad` is the list of seqs this phone refuses

The invariant is one line: **no path promotes, re-downloads or serves a `seq` in `bad`.** The two-strike rule is the whole safety story, and it only holds if every path checks the list. Four places where that would otherwise be ambiguous:

- **`bundle.applyUpdate` promotes only through step 3,** so it inherits all three of step 3's tests;
- **`current` is never added to `bad`.** Only a trial is, and only by the two-strike rule above. A phone that can put `current` in `bad` has nothing left to serve;
- **a built-in bundle whose `seq` is in `bad` is released from it as step 1 installs it.** A store install is user-initiated and is itself the replacement, so it overrides an earlier over-the-air judgement rather than being blocked by it;
- **entries below `state.floor` may be pruned at commit.** Check 4 already refuses them, so the list only has to remember seqs at or above the floor. Otherwise `bad` grows for the life of the install.

### The ready timer

- It is armed **only while serving a trial** (`trial` is not null and `serving == trial`). A `current` page is not on probation, so a slow start costs it nothing.
- It counts **15 seconds of foreground time**, starting at the entry page's `onPageStarted`, and pauses while the app is in the background.
- It commits **only if `app.ready()` comes from the page serving the trial**, with the same not-null guard. A `ready()` from a `current` page never commits anything, and neither does a late `ready()` from a page whose trial has already been given up on. Both halves of the guard do work: `trial` is null once a second strike marks the bundle bad, and `serving` is what catches the single-strike case, where `trial` deliberately stays set for the next UI start. Without the not-null half, `null == null` would commit `current = null`.
- **And only from a document that belongs to the bundle those fields name — which is a second test, not the same one.** `trial`, `serving` and the served manifest are all identified by `seq`, and `bundle.applyUpdate` sets them and *then* waits for the new bundle to load. Across that wait the state says "this release is on trial" while the document on screen is still the previous release's, alive and able to call bridge methods. A `ready()` from it passes every `seq` check and commits a bundle that has never rendered: no trial left, no strike to spend, and no rollback if it white-screens. An SPA re-mounting its root is one ordinary way to send that second call, because a client-side route change starts no page and nothing re-arms the window. So the host counts bundle swaps, records the count when each document starts, and commits only while the two agree.
- **The page owes exactly one `ready()` per page load, on every path that paints** — including a first-run gate, an empty state, a permission prompt, an error screen and an offline screen, none of which finish a data load. `ready()` written at the end of the data load is the common bug, and on a fresh install one of those other screens can be the whole first launch: the phone then rolls back code that was never broken.
- **This whole mechanism depends on the host revalidating bundle files.** A host that serves them `immutable` lets the WebView answer the trial with the *previous* release's JavaScript, so a release commits without ever running and a broken one is never rolled back. See [the host guide](/docs/guides/host/).
- **On commit:** `previous = current`, `current = trial`, `trial = null`, `trialFails = 0`, `serving = null`, `floor = max(floor, manifest.floor)`, then run garbage collection. Also drop `pending` if it is **at or below** the `seq` just committed, so the next UI start neither re-trials the live bundle nor promotes something the commit has overtaken.
- **On timeout:** count a failure, then reload `current` right away.
- **Giving up records the whole decision before the host awaits anything, and saves it.** The guard above is the only thing between a late `ready()` and a commit, and the page that missed its window is alive and still dispatching for the whole of the rollback — dropping the trial's cached rows, counting the failure, binding a new server, loading the previous release. Every one of those steps is asynchronous. If `serving` is cleared partway through instead of in the same step as the decision, a `ready()` landing in that gap passes the guard and **commits the bundle the host just gave up on, raising the floor and counting no failure** — the timer is already stopped, so nothing notices. It is reached by the ordinary shape of "fetch, cache the response, then call `ready()`", which is exactly the slow start that trips the window. The strike is counted and saved in the same step, for the same reason: other triggers call save on their own schedule, so a decision held only in memory can be written out as a cleared `serving` with no strike against it — which the next launch reads as a trial that owes nothing, and a bundle that white-screens can then be retried for ever without ever reaching two strikes. And because the trial's cached rows are dropped two steps later, that drop is told which `seq` it is dropping for: the still-running page can promote a *different* bundle with `applyUpdate` in between, and that one must not inherit the strike this one earned.
- **A mid-session reload runs step 4 only, never steps 1 to 3.** Both reload paths are mid-session, and re-entering the UI-start transitions breaks each of them differently. After `applyUpdate`, `trial` and `serving` are already set, so step 2's crash check is true **by construction** and the host spends a strike on the bundle it is about to show — two of those and a healthy release is in `bad`, which is final. After a timeout, step 4's first branch serves the **trial** again instead of `current`, so the user sees the broken bundle twice 15 seconds apart and the retry this page grants to the *next* UI start is spent in the same session. So: after `applyUpdate` serve the trial, and after a timeout serve `current` explicitly and leave `trial` set for the next launch.

### Garbage collection

It is **scheduled** by any transition that changed the kept set — a commit, a built-in supersede (step 1), a dropped `pending` or `trial` (steps 1 and 3), the two-strike `bad` marking, and `applyUpdate` dropping a bad `pending` — and it **runs on the first post-frame callback after that**, never inside the transition and never from a background isolate. Step 1 already pays for a manifest decode, a signature verify and a hash of every file it installs in front of the first frame; a directory walk and a SQLite transaction on top of that is the one launch that must not get slower.

Three ordering rules come with that. **Take the sync lease before deleting pairs, and skip the pair step if you cannot get it** — step 7 pulls a required pair under that lease and its manifest is not on disk until step 8, so a collector running mid-pull sees a pair no *kept* manifest requires, deletes it, and leaves a `pending` whose data is gone with nothing to re-pull it.

**Files carry the same hazard, and it is the one most likely to bite.** Step 6 renames files into the content-addressed store **before** step 8 writes the manifest, and step 7 sits between them for as long as a pair pull takes. A collector in that window computes its kept set from the live state, cannot see the `seq` being downloaded, and deletes exactly what step 6 has just fetched — after which step 1 stops on `pointer.seq <= pending` for ever, the trial 404s its entry page, and two strikes put a **healthy** release into `bad`. Hold the hashes of a manifest being fetched in an in-flight set from step 5 until step 8 finishes or the run gives up, and treat that set as kept. Skip `tmp-` names too: a download mid-rename is not a hash, so it is never in the kept set, and deleting it leaves step 6 renaming a file that is gone.

And on the two-strike path, **reload `current` first, then collect**: the trial's page is still on screen until the reload lands, and its lazily loaded chunks are files the marking just made collectable.

**A commit is not the only thing that frees disk, and it is not the most important one.** The built-in bundle's `requires.data` pins the oldest read-only pairs, and a store release is the only thing that ever changes it — so the one event most likely to make a pair collectable is precisely the one a commit-only collector misses. An app that ships mostly by store release, or a user who never leaves the app open long enough for the 30-minute check to find an OTA release, then never collects anything. On an offline-first app those stale pairs are the largest thing on disk: a 4 MB JSON seed becomes 7 MB of SQLite, and an obsolete copy of it sits there unreachable.

**A supersede collects one release behind.** Step 1 sets `previous = current`, so the store build it replaces is still kept; what a supersede frees is whatever fell out of `previous`. Two store releases in a row collect the first one's pairs on the second. That lag is fine — what was broken was collecting nothing, ever.

- **Keep** the manifests for `current`, `previous`, `pending`, `trial` and the built-in bundle, with every file they reference.
- **Delete** every other manifest and file.
- **Delete** each read-only `(bucket, schema)` pair no kept manifest requires.
- **Never delete a writable bucket this way.** No manifest ever lists one in `requires.data` — that field is only about read-only schema co-versioning — so a rule phrased as "delete every pair no manifest requires" wipes all of the user's own data on the first commit after an OTA. Skip the writable buckets before the kept-pairs test, and refuse them again in the store layer.

## `bundle.applyUpdate`

This is the only transition that runs mid-session: the web app calls it after `bundle.updateReady` (or after reading `bundle.status()` and finding a `pending`). It does **not** require `urgent` and never has — any `pending` promotes. It is a **full trial promotion**, not a shortcut.

- If there is no `pending`, or `pending` fails any of step 3's tests, it is a no-op and returns normally.
- Otherwise run steps 3 and 4 exactly as at UI start: `trial = pending`, clear `pending`, `trialFails = 0`, serve the trial, `serving = trial`, reload the WebView, start the ready timer.
- The ready timer and failure counting then apply unchanged, so an urgent bundle that white-screens costs two strikes and reverts like any other.

An urgent release must not become a rollback blind spot. The method is reachable only from the page the host is already serving, so it cannot be used to skip a check.

## `bundle.status`

Every stop in the algorithm above is a decision the page cannot otherwise see: `pending` stays null and nothing else moves, so step 2's rollout gate, step 7's data wait and a manifest that failed check 1 are one answer. `bundle.status` (since 6) returns `{ serving, pending, trial, reason, offered, checkedAt }`, where `reason` names the step:

| `reason` | The step |
|---|---|
| `idle` | no check has finished in this process yet |
| `unconfigured` | no `ota.base`, so the algorithm never runs |
| `uptodate` | step 1 — the pointer is not above `current`, `pending` or `trial` |
| `rollout` | step 2 — this install is outside the pointer's rollout percentage |
| `bad` | step 1 — the offered seq is on this install's `bad` list |
| `offline` | a fetch failed: the pointer, the manifest, the signature or a file; describes the attempt at `checkedAt` until another check completes |
| `rejected` | step 4 or check 7 — the manifest or a file's bytes failed verification |
| `needsStoreUpdate` | authenticated check-5 host incompatibility; revision-17 status includes requiredBridge |
| `toobig` | step 5, or step 7's data cap |
| `waitingForData` | step 7 — the `requires.data` pairs are not synced yet |
| `busy` | step 7 could not take the sync lease within its bounded wait |
| `ready` | step 8 — a `pending` is waiting for `bundle.applyUpdate` |

It reads state the host already keeps and never starts a request, so a page may poll it. `rejected` is the value to alert on in your own telemetry: it means verification failed. Legacy status declarations without requiredBridge also use it for host incompatibility. `waitingForData` is the one to show a user, because it is a healthy state that can last for days on an offline device.

## Rollback

Rolling back means rolling forward. Release the last good commit with `valence bundle` so it gets a new, higher `seq`, then point the channel at it. Pointing the channel at an older `seq` only cancels pending downloads, as in step 1 of the algorithm. Phones still trying a bad bundle revert on their own.

## Backups

Exclude all of `<appSupport>/valence/` from device backups, so a restore starts clean from the built-in bundle with a new `installId`. The SQLite database lives outside it and is backed up.

Concurrent update checks share one in-flight check. Step 7 reads completion evidence under the sync lease and holds that lease through durable pending publication. It waits up to five seconds for a competing ordinary sync, then defers without a trial failure. Required pairs remain incomplete after a partial page/chunk pull, including HTTP errors and byte-budget stops.

GC keeps in-flight publication manifests as well as hashes. If publication changes while a kept-set signature or asset verification awaits, GC rebuilds its snapshot before deleting files or manifests. It also validates that snapshot under the data lease before deleting read-only pairs. A newly pending bundle therefore retains both its code and its required data.

## Store-host updates

Revision 17 adds `needsStoreUpdate`, nullable `BundleStatus.requiredBridge` and
`minHost`, and fixed-destination `app.openStore()` (since 17). A signed manifest
`minHost` can require a newer native host and is cached for offline blocking.
Older schemas keep `rejected`; older runtimes cannot be forced. iOS uses the
store-compiled numeric `store.iosAppId` and remains experimental and untested.
See [Forcing an update](/docs/guides/forcing-an-update/) for setup, signed
withdrawal, rollout limits and retained-data behavior.

Revision 19 adds [`bundle.check` and `bundle.checked`](/docs/guides/bundle-checks/): request discovery explicitly, and re-read `bundle.status` after every completed check, including `needsStoreUpdate`. `bundle.updateReady` remains limited to bundles that become pending. Refresh tooling, declare the new names, regenerate and rebuild the host to opt in.
