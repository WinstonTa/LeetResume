# For the LeetWinston site: missed attempts in the index

The extension can now save submissions LeetCode did not accept. The site must accept the new
format **and be deployed before** the user switches **Save missed attempts** on, because it
rejects unknown fields.

## Do this first

Run `pnpm contract:sync` against the LeetResume commit that contains this file, run the tests
and deploy. An older validator rejects an index that has `failedAttempts`.

## What changed

Additive only; `version` stays 1. An optional top-level `failedAttempts` array, oldest first:

| Field | Required | Notes |
| --- | --- | --- |
| `slug`, `frontendId`, `title`, `difficulty`, `tags` | yes | Carried on the entry, because the problem may not be in `problems` |
| `date`, `at`, `lang`, `submissionId` | yes | As in `activity` |
| `status` | yes | LeetCode's verdict, e.g. `Wrong Answer` |
| `testsPassed`, `testsTotal` | no | Absent for compile errors, or if the page did not report them |
| `path` | yes | The code as submitted, under `problems/<dir>/attempts/` |
| `notes` | no | Same shape as other notes; what the author wrote about this miss |

Example fixtures: `fixtures/missed-attempts.index.json` and
`fixtures/invalid/duplicate-failed-attempt.json`.

## Rules to keep

- Misses are not in `activity`. Solve counts, streaks and heatmaps must not include them.
- `problems` still holds solved problems only. A slug that appears only in `failedAttempts` is
  unsolved.
- Attempt numbers are not stored. Order a problem's `failedAttempts` and `activity` entries by
  `at`, count up from 1, and start again after each accept (see `core/sync/attempt-log.ts`).
- `activity[].attempts` now also counts saved misses from before a page reload.

## Ideas for display (not required)

- On a problem page, a numbered timeline with tests passed and each attempt's code.
- A "still working on" list for unsolved problems.
