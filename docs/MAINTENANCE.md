# When LeetCode changes

The extension depends on undocumented behaviour of leetcode.com. Start here when solves stop
being captured. Run `pnpm build`, load `.output/chrome-mv3`, switch on **Developer mode** in the popup, reproduce, and press
**Copy LeetResume log**: the log shows which step failed.

| Assumption | Where | Symptom if it breaks |
| --- | --- | --- |
| Submit is `POST /problems/<slug>/submit/` through `window.fetch`, returning `{ submission_id }` | `core/leetcode/matchers.ts`, `entrypoints/leetcode-interceptor.content.ts` | Nothing happens on submit; no "submission detected" line |
| Result polling is `/submissions/detail/<id>/vN/check/` with `state: "SUCCESS"` | `core/leetcode/matchers.ts`, `verdict.ts` | Capture is about 10 s slower and has no percentiles |
| GraphQL at `/graphql` answers `submissionDetails(submissionId: Int!)` with `code`, `timestamp` (seconds), `statusCode`, `lang { name }` | `core/leetcode/graphql.ts` | "Solve not saved"; log says `graphql-error` or `malformed` |
| GraphQL answers `question(titleSlug)` with `questionFrontendId`, `title`, `difficulty`, `topicTags` | `core/leetcode/graphql.ts` | "question lookup failed" |
| `statusCode` 16 means still judging, 10 means accepted | `core/leetcode/graphql.ts`, `verdict.ts` | Accepted solves reported as failed, or a timeout |
| The `csrftoken` cookie is readable and sent as `x-csrftoken` | `entrypoints/leetcode-bridge.content.ts` | GraphQL requests rejected |
| Problem URLs are `/problems/<slug>/` | content script `matches`, `slugFromPath` | No scratchpad button (Developer mode on) |
| Opening a problem from the problem list or a study plan loads a new document (seen 15 December 2026, signed out) | content script `matches` | No scratchpad button (Developer mode on) until the page is reloaded |

The last row matters because content scripts are only injected when a document loads. If
LeetCode starts switching to problem pages without loading one, widen `matches` to
`https://leetcode.com/*` and update the manifest test and listing.

**Not yet verified on live LeetCode:** contest pages, languages other than Python3, SQL and
premium problems.

To record a new response shape, replace the payload in `fixtures/leetcode/` and run
`pnpm test`; the failures show what the parsers need.
