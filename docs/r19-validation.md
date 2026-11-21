# R19 documentation validation - 2026-10-27

Branch `codex/r19`, based on packages `afe2366c75670aa31811e0b2681fdc313f5d8751`.
Implementation documentation commit: `e577ba1`.

The plugin guide explains generated namespace and exact-method requirements,
event-only plugins, all-build startup rejection, older generated handlers and the
limits of declaration checks. The CLI reference explains doctor's warning rather
than implying native registration was executed. The README links the workflow.

`npm run build` passed: 37 pages and all SEO/link checks. `git diff --check` is clean.
The code branch's `docs/r19-validation.md` holds runtime decisions, security checks
and full gate results. No deployment or shared-branch mutation occurred. Android
device acceptance is separate; iOS remains experimental and untested.
