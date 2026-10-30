# Integration validation - 2026-10-30

## Current decision and scope

No must-have item is eligible: R1-R29 and the R30 compatibility correction are
already done. Read both apps' VALENCE_FINDINGS.md and newest completed reports:
Kundalini iteration 15 and app-c iteration 2. These replace the earlier app-a
acceptance input for this period.

Decision: preserve the frozen runtime, users' data and shipped signatures. The new
reports establish adoption progress without isolating a new framework defect.
Do not change SQLite retry budgets or launch semantics on recovered latency alone.
S1 remains deliberately deferred during the freeze; S2 needs a Play account.
Do not start the post-beta Playground as part of this acceptance refresh.

## Bases and branch inclusion

Code packages base: `d2e6970a983e8f1e1f030ea39b9861d487ea9db4`.
Site packages base: `ce19151baa1fdac40ac3208e70bb69388a8b538a`.

Checked the required queue in order: R8, R7, R6, R3, R4, R5, R9, R10, R14.
Every feature tip is already an ancestor of packages in both repositories.
All later numbered feature branches are also ancestors of packages in both repos.
There are no ready, unmerged feature branches to assemble and no conflict to
resolve. Code codex/integration fast-forwarded to packages; site
codex/integration was recreated from packages after preserving its previous
report-only tip as codex/integration-before-20261030-acceptance.
No merge into a protected branch occurred. Schema/builtins revision stays 16.

R30's legacy `link.initial` cutoff is already merged (code cdd39f0, site ead9e3b).
The API-signature part of app-c F-27 is documented by code d2e6970 and site ce19151.
This does not close the app's broader request for persistence, caps and cleanup
recipes, or establish that it has received these newer docs.

## App evidence and limits

Kundalini iteration 15 reports its first installed schema-16 release upgrade,
retaining 19,227 panchang rows, saved profiles and preferences; signed OTA
1793303605 reached pending, trial and commitment. Its former reminder-delivery
gap is now closed in the app findings. Checked
`test-evidence/iteration-15/F27-notification-record.txt` and visually inspected
`24-notification-fired.png`: package dev.lagna.panchang, id 2494,
daily_panchang channel, title "Friday in Kathmandu" and matching panchang body
are present. This establishes one observed delivery, not a universal timing,
reboot or device guarantee. The report describes recovery from an emulator
crash by rearming on launch. Its dayReady loading fix is app-owned; a slow first
read must not be treated as proof that a stored day is absent.

App-c iteration 2 reports retained release upgrade, fresh airplane seed launch,
offline edit/reconnect, camera/gallery/removal, share sheets, placed widget
updates, R3 denial/grant and a mixed task-history reminder tap. Checked its
rollback-second-logcat.txt and final-logcat.txt: broken 1793305716 failed twice
and was marked bad; final good 1793306236 committed. final-state.json confirms
pending/trial null and the bad sequence retained. r28-queue.json records
64 IDs in 674 bytes, replacement at cap and E_TOO_LARGE for overflow.
background-state-comparison.txt reports byte-identical activation state across
the worker; post-worker-sync-status.json records pending 0 and reason ok.
This was an eligible forced periodic run with an already-empty outbox, so it
does not prove natural scheduling or a fresh background push receipt.
The tested mixed F-29 sequence passed without clean-task recovery, but does not
reconstruct every historical intent flag/two-activity stack or isolate a package bug.

App-c's supplied create-valence artifact still required its local F-26 workaround.
snapshot-hashes.json records create-valence SHA256
43de7c06988a9e30516f848f960c056a86fec456bd5438c1c91ae3fc9c63102f and
bridge SHA256 0d77ac92993e130c7d9b6122ee1877d7d52ea26500689b038ed38296f02db820.
The report says both match iteration 1. Independently hashed the supplied CLI
tarball and read its CLI member without extracting files: the hash matches and
its link.initial entry lacks minSince: 9. Current packages includes that cutoff.
This confirms an older supplied artifact, not a fresh failure of current
packages' already-merged R30 correction.
Do not rewrite a shipped schema or baseline to accommodate that older tooling.
F-28 describes a recovered migration collision, not established data loss or deadlock.

## Fresh gates

Validation is against the packages bases above; subsequent commits change only
this report. Logs use the prefix `%TEMP%/valence-20261030-`.
| Gate | Result |
| --- | --- |
| Root npm test | 101 passed, zero failures/skips; generated Dart and strict/verbatim generated TS included |
| Core flutter test --no-pub --concurrency=2 | 542 passed |
| Core dart analyze --fatal-infos . | No issues |
| Core flutter pub publish --dry-run | Zero warnings |
| Push adapter tests / fatal-info analysis | 2 passed / no issues |
| Push adapter pub publish --dry-run | Zero warnings; one documented local-override hint |
| Bridge tests | 29 passed, zero failures/skips |
| Bridge strict/verbatim TypeScript / pack dry run | Passed / passed |
| Example flutter test --no-pub | 27 passed |
| Example codegen --check / signed built-in verification | written: [] / seq 1793209750 verified |
| Site build and SEO | 43 pages passed |
| Example flutter build apk --debug | Passed; 178.3 seconds command wall time (174.7 seconds Gradle) |
| py example/tool/check_no_firebase.py | PASS: core graph, manifest and all 19 DEX files contain no Firebase SDK references |
| Root npm pack --dry-run | Passed |
| Both repository diff checks | Passed |

The APK build used a 2 GiB Gradle heap, two workers and ActiveProcessorCount=2
only in its command environment. Its existing app_badge_plus Kotlin-plugin
migration warning remains. The Firebase audit ran through py on Windows and
printed PASS; the APK build alone is not counted as that audit.
All gates passed on their first completed run. No assertion or timeout was changed.
No new independent runtime review is claimed for this report-only change.

No emulator was acquired or operated in this run. App evidence was read only.
Positive biometrics, Firebase delivery and exact natural background timing remain
outside these checks; iOS remains experimental and untested. No package-version
change, test-app write, push or publication.

---

# Integration validation - 2026-10-29

## Adoption follow-up - 2026-10-29

Both apps' findings and newest iteration reports were read without writing to
either app: initially Kundalini iteration 13 and app-a iteration 14, then the new
Kundalini iteration-14 report created during this run. Its day-14 finding F-62
records that the vendored CLI did not recognize `notify.pendingIds`, generated
an abstract app-owned handler at the correct
`since: 16`, and gave no tooling-refresh diagnostic. The app reports that
`create-valence update` restored delegation. This is separate from F-57's
below-reservation declaration and does not demonstrate failure of the current
integrated generator. App-a F-36 still records supplied snapshot tooling rejecting
the live docs' nullable `SyncStatus.reason` addition. Matched artifact adoption
remains necessary; neither finding is closed by framework tests.

Kundalini iteration 14 adopts the guarded ID-only read with the older full-read
fallback and records a Gradle-daemon disappearance followed by a smaller heap
configuration. At read time its device and verification sections contained placeholders;
no completed iteration-14 build or device matrix is inferred from that draft.

No must-have row is `todo`, `codex: in progress` or `codex: changes requested`.
The code/site packages bases remain `41fed55` / `7bfe7bd`; every original queue
tip and R27/R28/R29 tip is an ancestor of the corresponding integration head.
Decision: retain this candidate, preserve data and shipped signatures, and record
the new adoption evidence. Keep this run scoped to integration validation while
there is no eligible must-have item. No branch reassembly is needed while both
bases and all ready tips remain unchanged.
A blanket rejection of unknown names under a built-in namespace would also reject
valid shipped custom methods such as Kundalini's `notify.daily`; any future
diagnostic must preserve that compatibility distinction.

Fresh verification on code `81c452a` / site `b55d0bf`:

| Gate | Result |
| --- | --- |
| Root npm test | 97 passed, zero skipped; generated Dart and strict/verbatim generated TS included; 380.1 seconds reported by Node |
| Core flutter test --no-pub --concurrency=1 | 541 passed; 1331.7 seconds command wall time |
| Core dart analyze --fatal-infos . | No issues; 214.9 seconds |
| Adapter tests / fatal-info analysis | 2 passed / no issues |
| Core / adapter pub publish --dry-run | Both zero warnings; adapter retains the documented local-override hint |
| Example flutter test --no-pub | 27 passed |
| Bridge tests / strict-verbatim TS / pack dry run | 29 passed, zero skipped / passed / passed |
| Site build and SEO | 42 pages passed |
| Example codegen / signed built-in verification | No stale files / seq 1793209750 verified |
| Example debug APK | Passed; 1458.2 seconds command wall time (Gradle reported 1450.6 seconds) |
| Core graph / APK Firebase audit | Passed: no Firebase package, manifest component or SDK reference in all 19 DEX files |

Test suites, analyzers, packaging and site gates passed on their first attempts,
with unchanged assertions and timeouts. Native commands ran serially after root tests. Logs are
`%TEMP%/valence-integration-20261029-refresh-*.log`; native command exit codes and
wall times are in `valence-integration-20261029-refresh-results.json`.
APK timing and its successful exit are in `valence-integration-20261029-refresh-apk-result.json`.

The APK used a command-local 2 GiB Gradle heap, 1 GiB metaspace, two workers and
ActiveProcessorCount=2 with a single-use daemon; no shared Gradle configuration
changed. The existing app_badge_plus KGP warning remains. A planned bounded
cancellation found the verified client had already exited: the original build
completed successfully, no process was stopped, and no smaller-heap retry ran.
The first post-build audit launcher exited 9009 because `python` resolved to the
Windows Store alias. The unchanged audit then passed through the installed
Python 3.13 interpreter located by `uv python find`; no Python installation or
source patch was needed. A thread snapshot was captured near daemon shutdown;
it does not establish a cause for the long build.

The first host-memory sample during generated-Dart analysis showed 261,216 KiB
free of 32,827,764 KiB; this is context, not a demonstrated cause of delay.
No new emulator run or independent review is claimed. Earlier release-AOT/device
evidence below retains its original scope and date.

## In plain terms

Firebase is now an optional native dependency through `valence_push`; hosts using
core alone keep local notifications and badges without Firebase. R28 retains
complete notification content while giving reconciliation a bounded ID read.
R29 names startup phases and pending database operations without changing retries,
transactions, leases or activation. The combined bridge/builtins revision stays
16, including the reserved `notify.pendingIds` delegation floor. No package
version or manifest format changed.

Decision: keep the security policy and lifecycle in core, extract only the
Firebase transport, and preserve users' data and shipped wire signatures. Moving
local notifications and badges too would enlarge the migration without being
needed for R27. Push adopters add the optional package, import its factory and
replace `ValencePush()` with `createFirebasePush()` after Firebase initialization.
The core example intentionally omits Firebase, including Google services setup.
The guide now tells push hosts to add that native setup themselves.

## Bases and merge order

Started fresh from code packages `41fed55615cbece1595766ccb83a31e47c1a0be5` and
site packages `7bfe7bd0a26ef734396537f2279685c329e47ff4`. Both worktrees are on
`codex/integration`. Original queue R8, R7, R6, R3, R4, R5, R9, R10, R14 was
checked in that order: every tip is already an ancestor of packages in both
repos. All later rows except R27/R28/R29 are marked done; those three ready,
unmerged branches were folded in numeric order:

| Item | Code feature tip | Code merge | Site feature tip | Site merge |
| --- | --- | --- | --- | --- |
| R27 | `8296d4e68753185c132c39da3c94369989818f27` | `3c72a8eae96e6e4a34315e262021ab857fc8c0ad` | `c4a8fad9bc2dc04f9b8033080608e1250785e08e` | `68a17e6d26d554420d8d4835ffbac4a9b8f04b3b` |
| R28 | `8d42a82d96ad124c3cbe122280b64a00f43371bb` | `c471abc7132550dd8e38e22bc1730daa71dd452f` | `0cbadc71c2f2d40aa11b5aa6b21cf114ab8ece65` | `b3d2da02b2959194c414165c9ceb3cf2483927ab` |
| R29 | `6e250677b3bc6510f7ef2ea3e7c2ddb4ab1a509f` | `f59c202799da6a43ae94941f97ca7ca0dc40734c` | `d5a98a85ea9e9c41aa3c2cde461e0e92de1aa555` | `7a6d32122aac3354495f2b423222e2e7a72c878b` |

Code changelogs conflicted at R29; site README conflicted at R28. Both sides'
entries were retained. Runtime code merged without conflict. No invented runtime
behavior or schema renumbering was used to resolve the merges. The earlier
integration candidate passed 97 root tests before the final setup-sentence
correction; a fresh assembly includes that correction on R27 and reruns every
gate. Earlier integration is retained at
`codex/integration-before-r27-20261029`; the pre-correction assembly is at
`codex/integration-r27-before-doc-fix-20261029`.

## Gates on the final combined implementation

Validated implementation heads: code `f59c202799da6a43ae94941f97ca7ca0dc40734c`,
site `7a6d32122aac3354495f2b423222e2e7a72c878b`. Only this report is committed
subsequently; runtime, generated code, signed assets and site content stay as tested.

| Gate | Result |
| --- | --- |
| Root npm test | 97 passed, zero skipped; generated Dart analyzed/exercised and generated strict TS included |
| Core flutter test --no-pub --concurrency=1 | 541 passed |
| Core dart analyze --fatal-infos . | No issues |
| Firebase adapter flutter test --no-pub | 2 passed |
| Adapter dart analyze --fatal-infos . | No issues |
| Example flutter test --no-pub | 27 passed |
| Core flutter pub publish --dry-run | 0 warnings |
| Adapter flutter pub publish --dry-run | 0 warnings, 1 documented local dependency-override hint; override excluded from upload |
| Bridge tests | 29 passed, zero skipped |
| Bridge strict/verbatim TypeScript / pack dry run | Passed / passed |
| Site build and SEO | 42 pages passed |
| Example debug APK | Passed, 68.4 seconds command wall time |
| Core graph / APK Firebase audit | Passed: no Firebase dependency, manifest component or SDK class reference in all 19 DEX files |
| Example codegen / signed built-in | No stale files / seq 1793209750 verified |
| Both repo diff checks | Passed |

Flutter gates ran sequentially after the root suite. Only the APK command used a
2 GiB Gradle heap, two workers and ActiveProcessorCount=2, without global Gradle
configuration changes. Its existing app_badge_plus KGP migration warning remains.
Adapter publication uses the development override for unpublished core; publish
core first and repeat resolution against that release before publishing the adapter.

Logs: `%TEMP%/valence-integration-r27-*.log`; command exit codes and timings are in
`valence-integration-r27-results.json`. The earlier pre-documentation-correction
97-test root pass is retained separately in `valence-integration-r27-root-before-doc-fix.log`.

The distinct initial R27 root failure (duplicate version-test declaration), its
correction and complete passing rerun are recorded in [R27 validation](r27-validation.md).
The audit first rejected the inherited Firebase-containing APK, then passed both
rebuilt candidates. Earlier separate attempts for [R28](r28-validation.md) and
[R29](r29-validation.md) remain recorded there; none is counted as a current pass.
No assertion or timeout was weakened. All current gates passed on their first
attempt after the final assembly. Beta acceptance remains open.

## Review and acceptance limits

The package checklist covers nonce/strict decoding, message caps and JSON escaping,
HTTPS-only image metadata, exact data-only sync hints including empty-notification
denial, passive startup and permission/APNs-gated registration, tap races and
subscription disposal. Runtime sync tests preserve the native token, lease, UI
store and activation state. R29's fixed labels omit SQL, paths, tokens and app
data, preserve transaction executors/original errors, and cancel observation
timers. Canonical OTA verification order, navigation lock, atomic state and
account/outbox boundaries remain unchanged. Independent improver review is still
required before merging into packages.

Read-only inputs: both apps' VALENCE_FINDINGS.md and newest reports, Kundalini 13
and app-a 14. Kundalini completed report 13 during this run: it now records startup
recovery after keep.xml and a queue readback, with 114 web tests and 35 native tests
rerun at iteration-14 startup. F-58 still records Firebase in its supplied binary.
Reminder firing, OTA, rollback and fresh install are explicitly unverified in that
iteration. This newer evidence supersedes the placeholder limitation recorded in
the earlier R27 validation note; no full device matrix is inferred.

App-a's last native build remains cancelled without a completed APK, its F-36
snapshot/docs mismatch still needs matched snapshots, and F-33/F-35 causes and
adoption acceptance remain open. R27 removes the framework dependency cause; it
does not close F-34's local-notification/desugaring cost or prove either app has
adopted this candidate. No new emulator session, app-data reset or test-app write
occurred. Android build/unit evidence is separate from delivery/device acceptance;
iOS remains experimental and untested. Firebase delivery still needs a maintainer
project. No shared-branch commit/merge, push, publication or package-version bump.
