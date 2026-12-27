# Changelog

## 0.1.0 (unreleased)

First public release.

- Saves accepted LeetCode submissions to your GitHub repository, one atomic commit per sync,
  with a `leetcode-index.json` and a generated README table.
- A notes panel after each accepted solve.
- Sign in with GitHub (GitHub App, device flow), or paste a fine-grained token.
- Edit notes for solved problems from the toolbar popup.
- Solving a problem again keeps every attempt's own code and notes; the README table lists the
  latest solves first.
- Optionally (off by default) commits missed attempts, numbered, with notes on what went
  wrong and a history in each problem's folder.
- Offline and failed uploads stay queued and retry.
- Light and dark popup themes.
- Developer mode: a scratchpad and a "Copy LeetResume log" button on problem pages.
