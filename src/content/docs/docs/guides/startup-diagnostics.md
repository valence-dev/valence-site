---
title: Startup and database waits
description: Capture startup phase timings and named database waits without clearing app data or guessing the cause of an Android stall.
sidebar:
  order: 7
---

Upgrade the Flutter `valence` runtime and ship a host build to get these diagnostics
(contracts section 5.1.1). No schema, codegen or web bundle change is needed.
The existing `Valence.open(log: ...)` callback receives them; the default logger
prefixes lines with `[valence]` in logcat.

## Locate the last startup phase

`Valence.open` reports entry and completion for `binding`, `links`, `directories`,
`store`, `state`, `services`, `seed`, and the configured `notifications` and `push`
phases. `elapsedMs` measures time since `open` began and `phaseMs` measures time in
the named phase:

```text
startup: phase=store status=begin elapsedMs=12 phaseMs=0
startup: phase=store status=complete elapsedMs=48 phaseMs=36
startup: phase=state status=begin elapsedMs=48 phaseMs=0
```

A failure reports `status=failed` before rethrowing the original error. A phase
entry without completion is the last observed boundary; it does not establish the
cause. `startup: complete` means `open` returned. The host widget's server, bundle
verification/selection, WebView and `ready()` are later work. It is not proof that
the page painted, a trial committed or an ANR cannot occur.

## Identify pending database work

Operations pending for ten seconds log every ten seconds, then report completion
or failure. Concurrent operations carry separate ids, scoped to the named isolate:

```text
store: waiting operation=store.get id=23 isolate=789 elapsedMs=10002
store: completed operation=store.get id=23 isolate=789 elapsedMs=10831
```

Labels cover runtime reads, writes, prefs, seed import, database opening and
configuration, sync status, observation writes and lease acquisition. Confirmed
lock errors and existing retry lines also name their operation. A pending future
may be waiting on a lock, sqflite scheduling or execution; these lines do not
identify the holder or prove deadlock. Timers depend on the event loop, so an
engine stall can delay or prevent output.

These logs do not cancel work, add retries or change lock/lease deadlines.
Fast operations produce no wait logs. Timers stop on success or failure. Labels
contain no SQL, arguments, paths, keys, values, tokens or account ids. Direct
app/plugin queries through `store.db` need their own instrumentation. The first
opener owns the cached store's logger in each isolate; direct `ValenceStore.open`
callers can pass `log` too.

## Capture a recurrence

Record the installed build and snapshot revision, and establish that Android
finished booting before interpreting a startup attempt. Capture logs before a
restart clears useful evidence:

```sh
adb logcat --pid=<app-pid> -v threadtime
adb shell dumpsys activity exit-info <app-id>
```

Use your actual app PID and package id. A logcat PID filter ends at process death;
capture the next PID separately for a restarted app. Keep captures local and
review existing app/native logs for private data before sharing them.

Preserve the database and account. A successful restart does not isolate the cause
of an earlier stall, and absence of a wait line does not prove absence of a lock.
Unit regression coverage is separate from Android device acceptance; iOS is
experimental and untested.

See [the host](/docs/guides/host/), [seed recovery](/docs/guides/seed-recovery/) and
[data and sync](/docs/guides/data-and-sync/) for the work these phases observe.
