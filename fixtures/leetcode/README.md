# LeetCode payload fixtures

Recorded from live LeetCode on 2026-12-15 (Two Sum, Python3) with the interception spike. They pin the capture code to what LeetCode really sends. If LeetCode changes a shape, record a new payload here and the tests will show what broke.

| File | Provenance |
| --- | --- |
| `check-pending.json` | Verbatim `/v2/check/` body while judging. |
| `check-accepted.json` | Verbatim `/v2/check/` body for an accepted submission. |
| `check-wrong-answer.json` | Verbatim except that the spike's log truncated the last key; `"judger_status_code":11` and the closing brace were restored by hand, matching `status_code`. |
| `question-two-sum.json` | The `question(titleSlug)` response as logged, wrapped in the GraphQL `data` envelope. |
| `submission-details-*.json` | Reconstructed from logged values (status, timestamp, runtime, memory, language, question stub) in the GraphQL envelope. The spike logged only the code's length, so the `code` strings are the Two Sum solutions from `spike/README.md`, not byte-for-byte what was submitted. |

`submission-details-pending.json` models the "still judging" state (`statusCode` 16) observed during polling. Its non-status fields (`runtimeDisplay`, `memoryDisplay`, `code`) are placeholders: the spike logged only that `hasDetails` was true and `statusCode` was 16.
