# Dependency baseline clarification - 2026-11-04

In plain terms: the local-notification guide now explicitly limits the historical
19.x connectivity workaround to that old combination. The paired code branch
`codex/dependency-baseline` removes the stale duplicate row from the copied skill
and restores one continuous baseline table. No package pin or API changes.

Evidence: reference app C iteration 87, F-45 and its scoped docs-scout review. This corrects
duplicated guidance, not a reproduced resolver failure or a fresh registry survey.
Read reference app B's iteration 18 report and both findings inventories too. reference app C's
Settings survival failure and historical F-44 remain open; recovered checks are
not a clean acceptance pass. Adoption must be verified after refreshing tooling.

Fresh November 4 branch validation: site build and SEO pass with 47 pages. Paired
code gates pass: 113 root tests without skips, 604 core tests and fatal-info
analysis, 2 push tests and fatal-info analysis, zero-warning pub dry runs (push
has one local-override hint), 29 example tests, debug APK, standalone Windows
Firebase audit over graph/manifest/19 DEX files, 36 bridge tests, strict/verbatim
TypeScript and both npm pack dry runs. Existing Kotlin plugin warning remains.
Logs: `%TEMP%/valence-baseline-*.log`; full table in the paired code note.
No test-app writes, protected-branch changes, push, publication or emulator
acceptance. Integration gates are recorded separately.
