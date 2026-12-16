# LeetResume

A Chrome extension (Manifest V3) that captures your accepted LeetCode submissions **and your thought process**, and syncs them to a GitHub repository in a single atomic commit. A companion site, [LeetWinston](https://github.com/WinstonTa/LeetWinston), renders that repository as a recruiter-friendly portfolio.

> **Status:** early development. The data contract, capture pipeline, GitHub sync and notes are built and unit-tested; capture, sync and the notes panel are verified in a real browser. See [Roadmap](#roadmap).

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

## How sync works

Captured solves wait in a durable queue and are pushed to your GitHub repository by the background worker. All of the logic is in [`core/sync/`](core/sync) and runs against an in-memory fake of the GitHub API in tests.

- **One atomic commit.** A sync reads the branch head, then writes the solution files, `leetcode-index.json` and the README as one commit through the Git Data API (blobs, tree, commit, fast-forward ref update). Either everything lands or nothing does.
- **Safe to repeat.** Solves are applied by submission id, so a retry after a lost response, a crash between commit and dequeue, or a double click never duplicates anything. A second sync of the same solve is a no-op that writes nothing.
- **Safe against your own pushes.** The ref update is not forced. If you pushed from another machine in the meantime, the sync rebuilds on top of your commit and tries again (up to 3 times) instead of overwriting it.
- **README is merged, not replaced.** Only the text between `<!-- LEETRESUME:START -->` and `<!-- LEETRESUME:END -->` is generated. Everything else you wrote stays. A README with broken markers is left untouched and the solve is still committed, with a warning.
- **A corrupt `leetcode-index.json` is never overwritten.** The sync stops and tells you instead.
- **Failures.** Rate limits, 5xx and network errors retry automatically with back-off (an alarm, plus a 15-minute safety-net drain). A bad token, missing repository or read-only token stops and says what to fix. Solves stay queued either way. A single solve the index rejects is shown in the popup and does not block the others.
- **Empty repositories** get an initial commit first, because the Git Data API cannot write to a repository with no commits.
- **Dates** use the timezone already in the repository's index, or your browser's timezone for a new one.

### Connecting GitHub

1. Create a repository (an empty one is fine).
2. Create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new) limited to that repository with **Contents: Read and write**.
3. Open the extension popup, enter `owner/repo` and the token, press **Test connection**, then **Save**.

The token is kept in `chrome.storage.local` (this device only, never synced) and is sent only to `api.github.com`. This is the interim sign-in; the Chrome Web Store release will use GitHub's OAuth device flow instead.

## Notes flow ("grace window")

1. On an accepted submission the pending solve is saved to `chrome.storage.local` immediately, so nothing is lost if the tab closes or the service worker is killed.
2. A non-blocking panel opens, pre-filled with any scratchpad draft written while solving.
3. Saving notes commits solution + notes together. Skip, or ~90 seconds without typing, commits the solution alone. The timer waits while you type (up to 15 minutes after the submission).
4. Notes for any solved problem can be added or edited later from the popup (**Notes for solved problems**). Each edit is queued and lands as a small commit that touches only `leetcode-index.json`, e.g. `notes: Two Sum`. Saving replaces the form's fields (a blank field removes it); `approaches` written by hand in the repository are preserved.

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
core/sync/       index update, README merge, GitHub client, sync engine, runner, settings
core/            message validation, durable pending queue
entrypoints/     WXT entrypoints (background, popup, content scripts)
schema/          JSON Schema, source of truth for the contract
fixtures/        valid and invalid example indexes (shared with LeetWinston) and recorded LeetCode payloads
spike/           throwaway script verifying interception on live LeetCode
tests/
```

Engineering conventions (commit format, test expectations) are in [GITHUB_BEST_PRACTICES.md](GITHUB_BEST_PRACTICES.md).

## Roadmap

- [x] Data contract v1, JSON Schema, validator, fixtures
- [x] Verify interception on live LeetCode ([`spike/`](spike/README.md))
- [x] Capture pipeline (page-world sniffer, isolated-world lookup, durable queue). Unit-tested against recorded payloads and verified end to end in Chrome on a wrong-then-accepted Two Sum (Python3).
- [x] GitHub sync with a personal access token: atomic commit, README merge, retries. Unit-tested against a fake GitHub; not yet tried against real GitHub.
- [x] Notes panel with scratchpad and grace window, and note editing from the popup. Verified in Chrome for the panel; popup editing is unit-tested but not yet tried in a browser.
- [ ] Backfill of past submissions
- [ ] OAuth device flow for the Chrome Web Store release
