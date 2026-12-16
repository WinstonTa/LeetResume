# LeetResume

A Chrome extension (Manifest V3) that captures your accepted LeetCode submissions **and your thought process**, and syncs them to a GitHub repository in a single atomic commit. A companion site, [LeetWinston](https://github.com/WinstonTa/LeetWinston), renders that repository as a recruiter-friendly portfolio.

> **Status:** early development. The data contract and the capture pipeline are built and tested; captured solves land in a local queue but are not synced to GitHub yet. See [Roadmap](#roadmap).

## How capture works

Verified against live LeetCode on 2026-12-15 (see [`spike/README.md`](spike/README.md)).

```
page world                          isolated world (bridge)                 background worker
leetcode-interceptor                leetcode-bridge                         background
  wraps window.fetch                  validates page messages                 validates, then queues
  sees POST .../submit/  ── id ──►    waits up to 10 s for the page's  ─────► solves in chrome.storage.local
  sees .../v2/check/    ─ verdict ─►  own verdict (a free hint), else         (PendingStore)
                                      polls submissionDetails itself
                                      fetches code + question via GraphQL
```

- **Hints, not truth.** Any script on the page can post messages, so what the page sends only starts a lookup. Everything stored (code, language, timestamp, and the accepted/not decision) comes from LeetCode's own `submissionDetails`, fetched with the user's session.
- **Fragile by design, so tolerant.** LeetCode already moved the check endpoint (`/check/` to `/v2/check/`). URL matching accepts any `/vN/`, and the polling fallback works even if the hint never arrives.
- **Failed attempts count.** A wrong answer is recorded as a failed attempt and reported with the next accept (`attempts`, `failedStatuses`). The failing test case and failed code are never stored.
- **Percentiles are snapshots.** Runtime and memory percentiles come from the judge's response and are stored with the time they were measured.
- **Nothing is lost.** Captured solves are written to a durable, serialized queue first.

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
pnpm build       # production build into .output/chrome-mv3 (what ships)
pnpm build:debug # debug build into .output/chrome-mv3-dev, with a diagnostics button
```

### Debug builds

`pnpm build:debug` adds a floating **Copy LeetResume log** button to LeetCode problem pages. One click copies a report for bug reports: version, page, the extension's recent log lines, and a summary of the queued solves (slug, language, attempts, percentiles, timestamps). It never includes your code. The button exists only in the debug build; the production build contains none of it (checked by searching the built bundle).

Layout:

```
core/contract/   pure, chrome-free logic: types, validation, paths, dates
core/leetcode/   URL matchers, verdict and GraphQL parsers, polling, attempt tracking, capture flow
core/            message validation, durable pending queue
entrypoints/     WXT entrypoints (background, content scripts)
schema/          JSON Schema, source of truth for the contract
fixtures/        valid and invalid example indexes (shared with LeetWinston) and recorded LeetCode payloads
spike/           throwaway script verifying interception on live LeetCode
tests/
```

Engineering conventions (commit format, test expectations) are in [GITHUB_BEST_PRACTICES.md](GITHUB_BEST_PRACTICES.md).

## Roadmap

- [x] Data contract v1, JSON Schema, validator, fixtures
- [x] Verify interception on live LeetCode ([`spike/`](spike/README.md))
- [x] Capture pipeline (page-world sniffer, isolated-world lookup, durable queue). Unit-tested against recorded payloads; not yet tested end to end in a browser.
- [ ] GitHub sync: serialized queue, atomic Git Data API commit, README marker merge
- [ ] Notes panel with scratchpad and grace window
- [ ] Backfill of past submissions
- [ ] OAuth device flow for the Chrome Web Store release
