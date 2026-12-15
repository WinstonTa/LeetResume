# LeetResume

A Chrome extension (Manifest V3) that captures your accepted LeetCode submissions **and your thought process**, and syncs them to a GitHub repository in a single atomic commit. A companion site, [LeetWinston](https://github.com/WinstonTa/LeetWinston), renders that repository as a recruiter-friendly portfolio.

> **Status:** early development. The data contract and its tests exist; the extension itself is not built yet. See [Roadmap](#roadmap).

## How the two repos fit together

```
LeetCode.com ──► LeetResume (this repo, extension) ──► your submissions repo ──► LeetWinston (portfolio site)
                 captures + commits                    leetcode-index.json       reads the index at build time
                                                       problems/<id>-<slug>/...
```

The only coupling between the repos is the JSON contract in [`schema/leetcode-index.schema.json`](schema/leetcode-index.schema.json). **This repo owns the schema and the fixtures**; LeetWinston vendors them and validates against them in CI.

## The data contract (v1)

Design decisions, and why:

| Decision | Why |
| --- | --- |
| Raw facts only: no stored `stats` or `streakDays` | Totals and streaks are derived by the reader. A stored streak is stale the next day. |
| Problems keyed by `slug` | Stable, URL-safe, and works for non-numeric ids such as `LCP 01`. |
| Append-only `activity` log | Re-solving a problem must not erase earlier days, or heatmaps and streaks are wrong. |
| `timezone` + local `date` per entry | A 6pm solve in Los Angeles is the next day in UTC; streaks follow the user's calendar. |
| One solution file per language | A C++ re-solve must not overwrite the Python solution. |
| `notes.thoughtProcess` (Markdown) + `approaches[]` | The reasoning, not just the code, is what a technical recruiter wants to read. |
| Index is the source of truth | One file to validate; notes are edited through the extension. |

Beyond JSON Schema, [`core/contract/validate.ts`](core/contract/validate.ts) enforces cross-field rules a schema cannot express: activity references known problems and languages, is chronological, has unique submission ids, and each `date` matches its timestamp in the index timezone.

## Notes flow ("grace window")

1. On an accepted submission the pending solve is saved to `chrome.storage.local` immediately, so nothing is lost if the tab closes or the service worker is killed.
2. A non-blocking panel opens, pre-filled with any scratchpad draft written while solving.
3. Saving notes commits solution + notes together. Skip, dismiss, or ~90 seconds of idle commits the solution alone.
4. Notes can be added later from the popup, as a second small commit.

## Development

Requires Node 22+ and pnpm.

```powershell
pnpm install
pnpm test        # unit tests (Vitest)
pnpm compile     # type-check
pnpm fixtures    # regenerate fixtures/ (deterministic)
pnpm dev         # WXT dev build with a launched browser
```

Layout:

```
core/contract/   pure, chrome-free logic: types, validation, paths, dates
entrypoints/     WXT entrypoints (background, popup, content scripts)
schema/          JSON Schema, source of truth for the contract
fixtures/        valid and invalid example indexes, shared with LeetWinston
spike/           throwaway script verifying interception on live LeetCode
tests/
```

Engineering conventions (commit format, test expectations) are in [GITHUB_BEST_PRACTICES.md](GITHUB_BEST_PRACTICES.md).

## Roadmap

- [x] Data contract v1, JSON Schema, validator, fixtures
- [ ] Verify interception on live LeetCode ([`spike/`](spike/README.md))
- [ ] Capture pipeline (MAIN-world sniffer, isolated-world GraphQL lookup)
- [ ] GitHub sync: serialized queue, atomic Git Data API commit, README marker merge
- [ ] Notes panel with scratchpad and grace window
- [ ] Backfill of past submissions
- [ ] OAuth device flow for the Chrome Web Store release
